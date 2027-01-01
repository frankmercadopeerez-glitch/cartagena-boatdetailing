"""Visual and navigation regression for shared boats. Only synthetic data, local assets."""
from pathlib import Path
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from functools import partial
from threading import Thread
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
server = ThreadingHTTPServer(('127.0.0.1', 0), partial(SimpleHTTPRequestHandler, directory=str(root)))
Thread(target=server.serve_forever, daemon=True).start()
origin = f'http://127.0.0.1:{server.server_port}'
mock = '''
localStorage.setItem('cbd_hadSession','1');
window.qa={listeners:{},unsubscribed:0,writes:0};
const listen=(name)=>(options,callback,error)=>{
  if(typeof options==="function") callback=options;
  qa.listeners[name]={callback,error};return ()=>qa.unsubscribed++;
};
window.firebase={initializeApp(){},auth(){return {onAuthStateChanged(cb){qa.auth=cb}}},
firestore(){return {collection(name){return {orderBy(){return {onSnapshot:listen(name)}},doc(){return {onSnapshot:listen(name)}},
  async add(note) { if(name!=="notas_cbd") throw Error("Unexpected write"); qa.note=note;qa.emit(name,false,[{...note,id:"list"}]) }}},
batch(){qa.writes++;throw Error('Unexpected write')}}}};
qa.emit=(name,cache,docs=[])=>qa.listeners[name].callback({metadata:{fromCache:cache},docs:docs.map(d=>({id:d.id,data:()=>d})),exists:true,data:()=>({})});
'''

screens = root/'artifacts'/'finance-portal'
screens.mkdir(parents=True, exist_ok=True)
try:
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome")
        context = browser.new_context(service_workers="block", reduced_motion="reduce", locale="es-CO")
        context.route("**/*", lambda r: r.continue_() if r.request.url.startswith(origin + "/") else r.abort())
        context.add_init_script(mock + '\nwindow.Chart = class {destroy(){}};')
        page = context.new_page()
        page.set_default_timeout(4000)
        errors = []
        page.on("pageerror", lambda err: errors.append(str(err)))
        page.goto(origin + "/finanzas.html")
        page.evaluate("""() => {
          qa.auth({uid:"local"});
          const row = (project, day, value, categoria, responsable, personal=false) => ({
            id:project+day, project, proyecto:project, fecha:'2026-12-'+day, hora:'13:00',
            motorVersion:1, motorType:value>0?'income':'expense', tipo:value>0?'ingreso':'gasto',
            monto:Math.abs(value), categoria, receptor:responsable, responsible:responsable,
            fundingSource:personal?'personal':'company', medio:'Transferencia'
          });
          qa.entries=[
            row("Bote Infinity - Dic 2026",28,1800000,"Anticipo","Frank"),
            row("Bote Infinity - Dic 2026",30,-249000,"Materiales / Insumos","Frank"),
            row("Bote Infinity - Dic 2026",31,-100000,"Mano de obra","Frank"),
            row("Bote Escualo",21,-12345678,"Materiales / Insumos","Cristian",true),
            row("Bote Escualo",29,-1100000,"Mano de obra","Frank",true),
            row("Botes de apoyo",12,1900000,"Anticipo","Cristian"),
            row("Botes de apoyo",17,-1750000,"Transporte","Cristian"),
            row("Yate de prueba",10,3500000,"Anticipo","Cristian"),
            row("Yate de prueba",14,-750000,"Tapicería","Cristian")
          ];
          qa.emit("config",false);
          qa.emit("transacciones",false,qa.entries);
        }""")
        page.wait_for_selector("#proyectos-list .boat")
        assert page.locator(".boat").count() == 4
        page.wait_for_function("[...document.querySelectorAll('.boat-cover')].every(i=>i.complete && i.naturalWidth)")
        assert page.locator("#main-nav svg").count() >= 4
        assert page.locator('a[href*="operaciones"]').count() == 0
        assert page.evaluate("getFinanceState().validation.valid")
        for width in (1440, 1280, 1100, 820, 390, 320):
            page.set_viewport_size({"width":width, "height":900 if width > 400 else 844})
            page.evaluate("window.scrollTo(0,0)")
            page.evaluate("document.fonts.ready")
            assert page.evaluate("document.documentElement.scrollWidth<=innerWidth"), width
            def capture(name):
                page.screenshot(path=str(screens/f"{name}-{width}.png"), animations="disabled")
            capture("fleet")
            page.locator(".boat-open").nth(1).click()
            assert page.locator("#boat-title").inner_text() == "Bote Escualo"
            assert "12.345.678" in page.locator("#boat-profile").inner_text()
            assert page.locator("#boat-dialog").evaluate("el=>el.scrollWidth<=el.clientWidth+1")
            capture("boat")
            page.keyboard.press("Escape")
            page.locator("#fleet-list").click()
            assert page.locator("#proyectos-list.compact").count() == 1
            capture("list")
            page.locator("#fleet-grid").click()
        page.locator(".accounts-shortcut").click()
        capture("accounts")
        page.locator("#nav-resumen").click()
        page.locator(".boat-open").first.click()
        page.locator('[data-action="note"]').click()
        page.locator('.nota-check-input input[type="text"]').fill("Inspeccionar cubierta")
        page.locator("#modal-nota").get_by_text("Guardar", exact=True).click()
        assert page.evaluate("qa.note.proyecto") == "Bote Infinity - Dic 2026"
        assert "Inspeccionar cubierta" in page.locator("#boat-notes").inner_text()
        page.keyboard.press("Escape")
        page.locator(".boat-open").nth(1).click()
        assert "Inspeccionar cubierta" not in page.locator("#boat-notes").inner_text()
        page.keyboard.press("Escape")
        page.locator("#boat-search").fill("INFIN")
        assert page.locator(".boat").count() == 1
        page.locator("#btn-privacy").click()
        page.locator(".boat-open").click()
        assert page.locator("#boat-profile .sv").first.evaluate("e=>getComputedStyle(e).filter!='none'")
        page.evaluate('qa.emit("transacciones",false,qa.entries.slice(1))')
        assert page.locator("#boat-profile li").count() == 2
        page.evaluate('qa.emit("transacciones",false,qa.entries)')
        page.locator('[data-action="gasto"]').click()
        assert page.locator("#tx-tipo").input_value() == "gasto"
        assert page.locator("#tx-proyecto").input_value() == "Bote Infinity - Dic 2026"
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
        capture("form")
        page.locator("#btn-privacy").click()
        page.locator("#nav-resumen").click()
        page.locator(".boat-open").click()
        page.locator('[data-action="ingreso"]').click()
        assert page.locator("#tx-tipo").input_value() == "ingreso"
        page.locator("#nav-resumen").click()
        page.locator(".boat-open").click()
        page.locator('[data-action="history"]').click()
        assert page.locator("#tx-table-body tr").count() == 3
        assert page.locator("#filter-proyecto").input_value() == "Bote Infinity - Dic 2026"
        capture("history")
        page.locator("#nav-resumen").click()
        page.locator("#project-create-open").click()
        assert page.locator("#project-create-dialog").is_visible()
        page.locator("#project-create-cancel").click()
        page.locator(".boat-open").click()
        page.evaluate("qa.auth(null)")
        assert not page.locator("#boat-dialog").is_visible()
        assert not page.locator("#boat-profile").inner_text()
        assert page.evaluate("qa.writes") == 0
        assert not errors, errors
        browser.close()
        print("PASS: responsive fleet, details, navigation, privacy, live changes and sign-out. No writes.")
finally:
    server.shutdown()
