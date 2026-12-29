"""Local browser integration test. Firebase is mocked; all external requests blocked."""
from pathlib import Path
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from functools import partial
from threading import Thread
from playwright.sync_api import sync_playwright
from datetime import datetime, timezone
import csv
import json

root = Path(__file__).resolve().parents[1]
server = ThreadingHTTPServer(('127.0.0.1', 0), partial(SimpleHTTPRequestHandler, directory=str(root)))
Thread(target=server.serve_forever, daemon=True).start()
origin = f'http://127.0.0.1:{server.server_port}'
today = datetime(2026, 12, 28, 17, tzinfo=timezone.utc)
screens = root/'artifacts'/'project-reserves-v54'
mock = '''
window.lucide = {createIcons(){}};
window.__writes=[];
window.__serial=0;
window.__charts={};
window.__revisions={};
window.Chart=class {constructor(ctx,config){window.__charts[ctx.canvas.id]=config}destroy(){}};
const qaDb={collection(){return {doc(id){return {id:id || 'qa-'+(++window.__serial),async set(data){window.__writes.push(data)}}}}},
async runTransaction(callback){await callback({
  get:async ref=>({data:()=>({repaymentRevision:window.__revisions[ref.id]})}),
  update(ref,data){window.__revisions[ref.id]=data.repaymentRevision},
  set(ref,data){window.__writes.push(data)}
})},
batch(){return {set(ref,data){window.__writes.push(data)},update(){},async commit(){}}}};
window.firebase={initializeApp(){},auth(){return {currentUser:{uid:'local-qa',email:'qa@example.invalid'},onAuthStateChanged(){}}},firestore(){return qaDb}};
'''
try:
    with sync_playwright() as pw:
        browser=pw.chromium.launch(channel='chrome',headless=True)
        context=browser.new_context(viewport={'width':390,'height':844}, reduced_motion='reduce', service_workers='block')
        context.route('**/*',lambda route: route.continue_() if route.request.url.startswith(origin) else route.abort())
        context.add_init_script(mock)
        page=context.new_page()
        page.clock.set_fixed_time(today)
        errors=[]
        page.on('pageerror',lambda err:errors.append(str(err)))
        page.goto(origin+'/finanzas.html',wait_until='load')
        page.evaluate('''() => {
          document.getElementById('lock-screen').classList.add('hidden');
          document.getElementById('main-app').classList.remove('hidden');
          document.getElementById('data-loading').style.display='none';
          financeTransactionsLoaded=true;proyectosEstadoLoaded=true;resetTransactionForm(); showTab('nuevo'); setTipo('gasto'); setReceptor('Frank');
        }''')
        assert page.locator('#tx-funding').input_value() == 'personal'
        page.locator('#tx-hora').fill('09:00')
        page.locator('#tx-monto').fill('200000')
        page.locator('#tx-descripcion').fill('Pago personal QA')
        page.locator('#btn-submit').click()
        page.wait_for_function('window.__writes.length === 1')
        assert page.evaluate('getFinanceState().personalDue.frank') == 200000
        assert page.evaluate('getFinanceState().cash') == 5302137
        assert page.locator('#cuenta-frank-val').inner_text().endswith('2.651.068')
        assert page.locator('#cuenta-cristian-val').inner_text().endswith('2.651.069')
        assert page.evaluate('getFinanceState().validation.valid')
        assert not page.locator('#personal-capital-summary').is_visible()
        assert 'capital personal' not in page.locator('#panel-resumen').inner_text().lower()
        assert not page.locator('#btn-equilibrar').is_visible()
        with page.expect_download() as summary:
            page.evaluate('exportarResumenCompleto()')
        with summary.value.path().open(encoding='utf-8-sig') as report:
            rows = list(csv.reader(report))
        monthly = rows.index(['MOVIMIENTO NETO DE CAJA (este mes)'])
        assert rows[monthly+2] == ['Frank', '0']
        assert ['Total', '5302137'] in rows
        assert ['Capital personal pendiente Frank', '200000'] in rows
        for width,height in [(390,844),(1366,768),(1920,900)]:
            page.set_viewport_size({'width':width,'height':height})
            page.evaluate("editTransaction(transactions[0].id)")
            assert page.locator('#tx-funding').input_value() == 'personal'
            assert page.locator('#campo-capital-personal').is_visible()
            assert not page.evaluate('document.documentElement.scrollWidth > innerWidth + 1')
        # Reclassifying an existing payment does not duplicate it.
        page.locator('#tx-funding').select_option('company')
        page.locator('#btn-submit').click()
        page.wait_for_function('getFinanceState().personalDueTotal === 0')
        assert page.evaluate('transactions.length') == 1
        page.evaluate('editTransaction(transactions[0].id)')
        page.locator('#tx-funding').select_option('personal')
        page.locator('#btn-submit').click()
        page.wait_for_function('getFinanceState().personalDueTotal === 200000')
        # Rehydrate exactly the stored record, as after a Firestore reload.
        page.evaluate('transactions = [{id:"rehydrated", ...window.__writes.at(-1)}]; renderAll()')
        assert page.evaluate('getFinanceState().personalDue.frank') == 200000
        page.evaluate("resetTransactionForm();showTab('nuevo');setTipo('gasto');setReceptor('Cristian')")
        page.locator('#tx-categoria').select_option(label='Devolución de capital personal')
        assert page.locator('#campo-devolucion-personal').is_visible()
        assert not page.locator('#campo-capital-personal').is_visible()
        page.locator('#tx-beneficiary').select_option('frank')
        page.locator('#tx-hora').fill('10:00')
        page.locator('#tx-monto').fill('50000')
        page.locator('#btn-submit').click()
        page.wait_for_function('getFinanceState().personalDueTotal === 150000')
        assert page.evaluate('getFinanceState().cash') == 5252137
        assert page.locator('#kpi-retiros-capital').inner_text().replace('\xa0',' ') == '$ 0'
        assert page.evaluate('getFinanceState().validation.valid')
        assert page.locator('#btn-equilibrar').is_visible()
        assert page.locator('#btn-equilibrar').get_attribute('data-amount') == '25000'
        screens.mkdir(parents=True,exist_ok=True)
        page.evaluate("document.getElementById('toast').style.display='none'")
        before_report = page.evaluate('window.__writes.length')
        link = page.locator('#ver-reembolsos')
        for width in (320,390,1366):
            page.set_viewport_size({'width':width,'height':844})
            page.evaluate("showTab('resumen')")
            assert link.is_visible() and link.bounding_box()['height'] >= 44
            assert link.evaluate('el => el.scrollWidth <= el.clientWidth + 1')
            assert '150.000' in link.inner_text()
            link.screenshot(path=str(screens/f'reimbursements-{width}.png'),animations='disabled')
            if width == 320:
                link.get_by_text('Reembolsos pendientes').click(timeout=5000)
            elif width == 390:
                page.evaluate('togglePrivacy()')
                page.locator('#kpi-reembolsos').click(timeout=5000)
                assert page.evaluate("privacyMode && getComputedStyle(document.getElementById('personal-capital-summary')).filter !== 'none'")
                page.evaluate('togglePrivacy()')
            else:
                link.press('Enter')
            page.evaluate('() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))')
            assert page.locator('#nav-estadisticas.active').count() == 1
            assert page.evaluate("document.activeElement.id === 'personal-capital-report'")
            title = page.locator('#personal-capital-title').bounding_box()
            nav = page.locator('#main-nav').bounding_box()
            assert nav['y']+nav['height'] <= title['y'] < 210, (width, nav, title)
            page.screenshot(path=str(screens/f'reimbursements-detail-{width}.png'),animations='disabled')
        assert page.evaluate('window.__writes.length') == before_report
        assert page.evaluate('getFinanceState().cash') == 5252137
        assert page.locator('#personal-capital-summary').is_visible()
        assert '150.000' in page.locator('#personal-capital-summary').inner_text()
        assert page.locator('.pay-reimbursement').count() == 1
        assert 'Abonado:' in page.locator('.repayment-row').inner_text()
        assert 'Devuelto' not in page.locator('#personal-capital-summary').inner_text()
        assert not page.locator('#cerrados-list').is_visible()
        page.locator('#view-history').click()
        assert page.locator('.personal-capital-partner').count() == 2
        assert page.locator('.personal-capital-row').count() == 2
        report_text=page.locator('#personal-capital-summary').inner_text()
        report_text=report_text.replace('\xa0',' ')
        assert 'Pago personal QA' in report_text
        assert 'Prueba' not in report_text
        assert 'APORTADO' in report_text and '$ 200.000' in report_text
        assert 'DEVUELTO' in report_text and '$ 50.000' in report_text
        assert 'PENDIENTE' in report_text and '$ 150.000' in report_text
        assert 'Sin movimientos de capital personal' in report_text
        page.evaluate("closeMasDrawer();document.getElementById('toast').style.display='none'")
        for width,height in [(390,844),(1366,768),(1920,900)]:
            page.set_viewport_size({'width':width,'height':height})
            assert not page.evaluate('document.documentElement.scrollWidth > innerWidth + 1')
            screens.mkdir(parents=True,exist_ok=True)
            page.locator('#personal-capital-summary').screenshot(path=str(screens/f'report-{width}.png'))
        assert page.evaluate('__charts["chart-categorias"].data.datasets[0].data.reduce((a,b)=>a+b,0)') == 200000
        page.evaluate("setReportesVista('anio')")
        assert page.evaluate('__charts["chart-semanal"].data.datasets[0].data.reduce((a,b)=>a+b,0)') == -200000
        page.evaluate("resetTransactionForm();showTab('nuevo');setTipo('gasto');setReceptor('Cristian')")
        page.locator('#tx-categoria').select_option(label='Devolución de capital personal')
        page.locator('#tx-beneficiary').select_option('frank')
        page.locator('#tx-hora').fill('11:00')
        page.locator('#tx-monto').fill('150000')
        page.locator('#btn-submit').click()
        page.wait_for_function('getFinanceState().personalDueTotal === 0')
        assert page.evaluate('getFinanceState().totalExpenses') == 11903959
        assert page.evaluate('getFinanceState().cash') == 5102137
        assert page.locator('#btn-equilibrar').is_visible()
        assert not errors,errors
        print(json.dumps({'result':'passed','viewports':[390,1366,1920], 'checks':['personal expense save','debt and cash','CSV','edit and reclassify','stored payload rehydration','partial and full repayment','no duplicate expense in charts','no overflow','no browser errors']}))
        # One payout split between profit and personal reimbursement, plus unrelated withdrawals.
        page.evaluate('''() => {
          const movement = (id, motorType, categoria, monto, extra={}) => makeFinanceEvent(motorType, {
            id, fecha:'2026-12-28', hora:'21:23', tipo:'gasto', categoria, monto,
            responsible:'Frank', receptor:'Frank', descripcion:categoria, medio:'Transferencia',
            project:'Prueba', proyecto:'Prueba', fundingSource:'company', ...extra
          });
          transactions = [
            movement('prior','profit_withdrawal','Retiro de Profit',10000,{fecha:'2026-11-30'}),
            movement('expense','expense','Mano de Obra',600000,{hora:'09:00',fundingSource:'personal'}),
            movement('capital','capital_contribution','Aporte de Capital',50000,{hora:'10:00',tipo:'ingreso'}),
            movement('other','capital_withdrawal','Retiro de Capital',50000,{hora:'11:00'}),
            movement('refund','personal_repayment','Devolución de capital personal',600000,{beneficiary:'frank'}),
            movement('profit','profit_withdrawal','Retiro de Profit',112729)
          ];
          renderAll();showTab('resumen');
          document.getElementById('toast').style.display='none';
        }''')
        assert page.evaluate('getFinanceState().validation.valid')
        assert page.evaluate('getFinanceState().cash') == 5302137 - 10000 - 712729
        assert page.evaluate('getFinanceState().personalDue.frank') == 0
        kpi = page.locator('#kpi-retiros-capital')
        for width in (390,1366):
            page.set_viewport_size({'width':width,'height':844})
            assert kpi.inner_text().replace('\xa0',' ') == '$ 112.729'
            grid = kpi.locator('../..')
            grid.evaluate("el => el.scrollIntoView({block:'center',behavior:'instant'})")
            assert grid.locator('.kpi-card:visible').count() == 6
            assert grid.evaluate('el => el.scrollWidth <= el.clientWidth + 1')
            grid.screenshot(path=str(screens/f'profit-{width}.png'),animations='disabled')
        with page.expect_download() as summary:
            page.evaluate('exportarResumenCompleto()')
        with summary.value.path().open(encoding='utf-8-sig') as report:
            rows = list(csv.reader(report))
        assert ['Retiros de Profit','112729'] in rows
        assert ['Retiros de Capital','50000'] in rows
        assert ['Devoluciones de capital personal','600000'] in rows
        page.evaluate("document.getElementById('toggle-todos-meses').checked = true")
        kpi.click(timeout=5000)
        assert not page.locator('#toggle-todos-meses').is_checked()
        assert page.locator('#tx-table-body tr').count() == 1
        assert '112.729' in page.locator('#tx-table-body').inner_text()
        assert not errors,errors
        print('Monthly profit withdrawal, details and CSV exclude repayments and capital: passed')
        # Separate zero-opening fixture, using real UI and a mocked database.
        zero=browser.new_context(viewport={'width':390,'height':844},reduced_motion='reduce',service_workers='block')
        def zero_route(route):
            if route.request.url == origin+'/finanzas.html':
                html=(root/'finanzas.html').read_text(encoding='utf-8').replace('const FINANCE_OPENING = FINANCE_ENGINE.OPENING_STATE;', 'const FINANCE_OPENING = {asOf:"2026-07-12",asOfTime:"19:02",cash:0,capital:{frank:0,cristian:0}};')
                route.fulfill(status=200,content_type='text/html',body=html)
            elif route.request.url.startswith(origin): route.continue_()
            else: route.abort()
        zero.route('**/*',zero_route)
        zero.add_init_script(mock)
        z=zero.new_page()
        z.clock.set_fixed_time(today)
        z.on('pageerror',lambda err:errors.append(str(err)))
        z.on('dialog',lambda dialog:dialog.accept())
        z.goto(origin+'/finanzas.html',wait_until='load')
        z.evaluate("financeTransactionsLoaded=true;proyectosEstadoLoaded=true;document.getElementById('lock-screen').classList.add('hidden');document.getElementById('main-app').classList.remove('hidden');document.getElementById('data-loading').style.display='none';resetTransactionForm();showTab('nuevo');setTipo('gasto');setReceptor('Frank')")
        z.locator('#tx-hora').fill('08:00')
        z.locator('#tx-proyecto').fill('Prueba capital')
        z.locator('#tx-monto').fill('200000')
        z.locator('#btn-submit').click()
        z.wait_for_function('getFinanceState().personalDueTotal === 200000')
        z.evaluate("resetTransactionForm();showTab('nuevo');setTipo('ingreso');setReceptor('Cristian')")
        z.locator('#tx-hora').fill('09:00')
        z.locator('#tx-proyecto').fill('Prueba capital')
        z.locator('#tx-monto').fill('1000000')
        z.locator('#btn-submit').click()
        z.wait_for_function('getFinanceState().cash === 1000000')
        assert z.locator('#btn-equilibrar').get_attribute('data-amount') == '500000'
        assert z.locator('#btn-equilibrar').get_attribute('data-from') == 'Cristian'
        assert z.locator('#btn-equilibrar').get_attribute('data-to') == 'Frank'
        z.evaluate("document.getElementById('toast').style.display='none'")
        for width,height in [(390,844),(1366,768),(1920,900)]:
            z.set_viewport_size({'width':width,'height':height})
            assert not z.evaluate('document.documentElement.scrollWidth > innerWidth + 1')
            assert 'capital personal' not in z.locator('#panel-resumen').inner_text().lower()
            (root/'artifacts').mkdir(exist_ok=True)
            z.screenshot(path=str(screens/f'balance-{width}.png'),animations='disabled')
        z.locator('#btn-equilibrar').click()
        z.wait_for_function('getFinanceState().settlement === null')
        assert z.evaluate('getFinanceState().balanceByPartner') == {'frank':500000,'cristian':500000}
        assert z.evaluate('getFinanceState().personalDue.frank') == 200000
        assert not z.locator('#btn-equilibrar').is_visible()
        # Only a repayment can discharge the debt, even from the same account.
        z.evaluate("resetTransactionForm();showTab('nuevo');setTipo('gasto');setReceptor('Frank')")
        z.locator('#tx-categoria').select_option(label='Devolución de capital personal')
        z.locator('#tx-beneficiary').select_option('frank')
        z.locator('#tx-hora').fill('13:00')
        z.locator('#tx-monto').fill('200000')
        z.locator('#btn-submit').click()
        z.wait_for_function('getFinanceState().personalDueTotal === 0')
        assert z.evaluate('getFinanceState().balanceByPartner') == {'frank':300000,'cristian':500000}
        assert z.evaluate('getFinanceState().personalReturned.frank') == 200000
        assert z.evaluate('getFinanceState().cash') == 800000
        assert z.evaluate('getFinanceState().totalExpenses') == 200000
        assert not errors,errors
        print('Cash-only equalization and explicit reimbursement: passed')
        z.evaluate("resetTransactionForm();showTab('nuevo');setTipo('gasto');setReceptor('Cristian')")
        z.locator('#tx-hora').fill('15:00')
        z.locator('#tx-proyecto').fill('Materiales QA')
        z.locator('#tx-monto').fill('12345678')
        z.locator('#btn-submit').click()
        z.wait_for_function('getFinanceState().personalDue.cristian === 12345678')
        assert z.evaluate('getFinanceState().cash') == 800000
        z.evaluate("showTab('estadisticas');document.getElementById('toast').style.display='none'")
        for width in (320,390,768,1366):
            z.set_viewport_size({'width':width,'height':850})
            z.locator('#personal-capital-summary').screenshot(path=str(screens/f'pending-{width}.png'),animations='disabled')
            assert z.locator('.personal-capital-total').evaluate_all(
                'items => items.every(el => el.scrollWidth <= el.clientWidth + 1)'
            ),width
        assert not errors,errors
        # Closed job funded from another job, plus a retroactive closure.
        z.evaluate('''() => {
          const tx = (id, project, fecha, monto, motorType, categoria) => makeFinanceEvent(motorType, {
            id, project, proyecto:project, fecha, hora:'12:00', monto, categoria,
            tipo:motorType==='income'?'ingreso':'gasto', descripcion:categoria,
            responsible:'Cristian', receptor:'Cristian', fundingSource:'company', medio:'Efectivo'
          });
          const close = (project, fecha) => makeFinanceEvent('project_close', {
            id:'close-'+project, project, proyecto:project, fecha, hora:'23:59'
          });
          transactions = [
            tx('historical','Yate antiguo','2026-08-22',114500,'income','Anticipo'),
            tx('advance','Yate de prueba','2026-10-26',2500000,'income','Anticipo'),
            tx('expense','Yate de prueba','2026-10-28',1000000,'expense','Mano de Obra'),
            {...tx('cash','Bote de prueba','2026-11-19',1000000,'income','Saldo Final'),receptor:'Frank'},
            tx('paint','Bote de prueba','2026-11-19',350000,'expense','Mano de Obra'),
            tx('retained','Bote de prueba','2026-11-19',350000,'profit_withdrawal','Retiro de Profit'),
            close('Bote de prueba','2026-12-28'),
            close('Hace 30 días','2026-11-28'),
            close('Hace 29 días','2026-11-29')
          ];
          resetTransactionForm();renderAll();showTab('resumen');
        }''')
        z.set_default_timeout(5000)
        for record, amount in [('paint','300000'),('retained','500000')]:
            z.evaluate('id => editTransaction(id)', record)
            assert z.locator('#tx-proyecto').input_value() == 'Bote de prueba'
            z.locator('#tx-monto').fill(amount)
            z.locator('#tx-reserve-project').select_option('Yate de prueba')
            z.locator('#btn-submit').click()
            z.wait_for_function('window.__writes.at(-1).reserveProject === "Yate de prueba"')
            assert z.evaluate('window.__writes.at(-1).monto') == int(amount)
            assert z.evaluate('transactions.length') == 9
        assert z.evaluate('getFinanceState().projects["Yate de prueba"].funds.cristian') == 700000
        assert z.evaluate('getFinanceState().projects["Bote de prueba"].closed')
        z.evaluate('editTransaction("paint")')
        assert z.locator('#tx-reserve-project').input_value() == 'Yate de prueba'
        z.evaluate("cancelarEdicion();showTab('resumen')")
        before=z.evaluate('getFinanceState().balanceByPartner')
        z.set_viewport_size({'width':390,'height':844})
        z.get_by_role('button',name='Revisar cierre: Yate antiguo').click()
        z.locator('#cierre-proyecto-check').check()
        for date in ['2026-08-21','2026-12-29','']:
            z.locator('#cierre-fecha').fill(date)
            assert z.locator('#cierre-proyecto-confirmar').is_disabled()
        z.locator('#cierre-fecha').fill('2026-10-10')
        z.locator('#cierre-proyecto-overlay').screenshot(path=str(screens/'cierre.png'))
        z.locator('#cierre-proyecto-confirmar').click()
        z.wait_for_function('getFinanceState().projects["Yate antiguo"].closed')
        assert z.evaluate('window.__writes.at(-1).fecha') == '2026-10-10'
        assert z.evaluate('getFinanceState().balanceByPartner') == before
        assert z.evaluate('getFinanceState().validation.valid')
        assert z.locator('#proyectos-list .proj-card').count() == 1
        assert z.locator('#kpi-saldo-capital').inner_text().endswith('700.000')
        for width in (320,390,1366):
            z.set_viewport_size({'width':width,'height':844})
            z.evaluate("showTab('resumen');document.getElementById('toast').style.display='none'")
            assert 'Bote de prueba' not in z.locator('#panel-resumen').inner_text()
            assert 'Yate antiguo' not in z.locator('#panel-resumen').inner_text()
            assert not z.evaluate('document.documentElement.scrollWidth > innerWidth + 1')
            z.locator('#kpi-saldo').locator('..').screenshot(path=str(screens/f'cash-{width}.png'))
            z.locator('#ver-reembolsos').click(timeout=5000)
            assert z.locator('#personal-capital-summary').is_visible()
            assert 'No hay reembolsos pendientes' in z.locator('#personal-capital-summary').inner_text()
            assert z.locator('.pay-reimbursement').count() == 0
            z.locator('#view-history').click()
            assert z.locator('#cerrados-list .proj-card').count() == 2
            assert 'Hace 29 días' in z.locator('#cerrados-list').inner_text()
            assert 'Hace 30 días' not in z.locator('#cerrados-list').inner_text()
            z.locator('#cerrados-list').locator('..').screenshot(path=str(screens/f'archive-{width}.png'))
            assert not z.evaluate('document.documentElement.scrollWidth > innerWidth + 1'), z.evaluate('''() =>
              [...document.querySelectorAll('#panel-estadisticas *')].filter(el=>el.getBoundingClientRect().right > innerWidth+1)
              .map(el=>[el.tagName, el.id, el.className, el.getBoundingClientRect().right]).slice(0,10)''')
        z.locator('#cerrados-periodo').select_option('all')
        assert z.locator('#cerrados-list .proj-card').count() == 4
        assert '10/10/2026' in z.locator('#cerrados-list').inner_text()
        z.locator('#cerrados-list').get_by_text('Yate antiguo',exact=True).click()
        assert z.locator('#filter-proyecto').input_value() == 'Yate antiguo'
        assert z.locator('#tx-table-body tr').count() == 1
        assert 'undefined' not in z.locator('#tx-table-body').inner_text()
        assert not errors,errors
        print('Advance source, closing date, 30-day archive, full project history: passed')
        # Two partners, a settled contribution, and two different sources for one item.
        z.evaluate('''() => {
          financeStreamsOnline.transactions=true; financeStreamsOnline.projects=true;
          const tx = (id, project, monto, responsible, descripcion, motorType="expense") =>
            makeFinanceEvent(motorType, {id, project, proyecto:project, fecha:"2026-12-23", hora:"09:00",
              monto, responsible, receptor:responsible, descripcion,
              categoria:motorType==="expense" ? "Materiales / Insumos" : "Anticipo",
              fundingSource:motorType==="expense" ? "personal" : "company",
              tipo:motorType==="income"?"ingreso":"gasto"});
          transactions=[
            tx("depositA","Infinity",951900,"Frank","Pulido","income"),
            tx("depositB","Yago",700000,"Cristian","Trabajos","income"),
            tx("old","Compra previa",150000,"Frank","Compra saldada"),
            tx("patio","Shaula",500000,"Frank","Pago a Wilington por días de patio"),
            tx("switch","Shaula",1200000,"Frank","Compra de switches usados"),
            tx("work","Shaula",5000000,"Cristian","Abono a Wilington Berrick por trabajos"),
            {...tx("paid","Compra previa",150000,"Frank","Reembolso anterior","personal_repayment"),
              fecha:"2026-12-24",beneficiary:"frank",categoria:"Devolución de capital personal",reserveProject:"Infinity"},
          ];
          renderAll();showTab("resumen");document.getElementById("toast").style.display="none";
        }''')
        writes=z.evaluate('window.__writes.length')
        for width in (320,390,1366):
            z.set_viewport_size({'width':width,'height':844})
            z.evaluate("showTab('resumen')")
            z.locator('#ver-reembolsos').click()
            assert z.locator('.pay-reimbursement').count() == 3
            assert 'Compra saldada' not in z.locator('#personal-capital-summary').inner_text()
            assert 'Reembolso anterior' not in z.locator('#personal-capital-summary').inner_text()
            assert not z.evaluate('document.documentElement.scrollWidth > innerWidth + 1')
            z.locator('#personal-capital-report').screenshot(path=str(screens/f'pay-list-{width}.png'))
            z.locator('[data-expense="switch"]').click()
            assert 'Frank' in z.locator('#repayment-title').inner_text()
            assert z.locator('#repayment-submit').is_disabled()
            z.locator('input[name=payer][value=cristian]').check()
            assert z.locator('#repayment-source').input_value() == 'Yago'
            assert '700.000' in z.locator('#repayment-preview').inner_text()
            assert z.locator('#repayment-submit').is_disabled()
            z.locator('#repayment-amount').fill('600000')
            assert z.locator('#repayment-submit').is_enabled()
            assert '600.000' in z.locator('#repayment-preview').inner_text()
            assert z.locator('#repayment-dialog').evaluate('el => el.scrollWidth <= el.clientWidth + 1')
            assert z.locator('#repayment-dialog').evaluate('el => el.scrollHeight <= el.clientHeight + 1')
            z.screenshot(path=str(screens/f'pay-dialog-{width}.png'))
            z.locator('#repayment-cancel').click()
            assert z.evaluate('window.__writes.length') == writes
        before_expense=z.evaluate('getFinanceState().totalExpenses')
        z.locator('[data-expense="switch"]').click()
        z.locator('input[name=payer][value=cristian]').check()
        z.locator('#repayment-amount').fill('600000')
        z.locator('#repayment-method').select_option('Efectivo')
        z.locator('#repayment-submit').click()
        z.locator('#repayment-dialog').wait_for(state='hidden',timeout=4000)
        assert z.evaluate('window.__writes.length') == writes+1
        assert z.evaluate('window.__writes.at(-1).reimbursementFor') == 'switch'
        assert z.evaluate('window.__writes.at(-1).medio') == 'Efectivo'
        assert z.evaluate('getFinanceState().balanceByPartner') == {'frank':801900,'cristian':100000}
        assert z.evaluate('getFinanceState().projects.Yago.funds.cristian') == 100000
        assert 'Abonado' in z.locator('.repayment-row').filter(has_text='switches').inner_text()
        z.locator('[data-expense="switch"]').click()
        assert z.locator('#repayment-amount').input_value() == '600.000'
        assert z.locator('input[name=payer]:checked').count() == 0
        z.locator('input[name=payer][value=frank]').check()
        assert z.locator('#repayment-source').input_value() == 'Infinity'
        z.locator('#repayment-submit').click()
        z.locator('#repayment-dialog').wait_for(state='hidden',timeout=4000)
        assert z.locator('[data-expense="switch"]').count() == 0
        assert z.locator('.pay-reimbursement').count() == 2
        assert z.evaluate('window.__writes.length') == writes+2
        assert z.evaluate('getFinanceState().balanceByPartner') == {'frank':201900,'cristian':100000}
        assert z.evaluate('getFinanceState().totalExpenses') == before_expense
        assert z.evaluate('getFinanceState().personalDueTotal') == 5500000
        assert z.evaluate('getFinanceState().validation.valid')
        # A payment made in a second tab has changed the original expense.
        z.locator('[data-expense="patio"]').click()
        z.locator('input[name=payer][value=frank]').check()
        z.locator('#repayment-amount').fill('50000')
        z.evaluate('window.__revisions.patio="second-tab"')
        z.locator('#repayment-submit').click()
        assert 'cambió' in z.locator('#repayment-preview').inner_text()
        assert z.evaluate('window.__writes.length') == writes+2
        z.locator('#repayment-cancel').click()
        z.evaluate('''() => {
          transactions.push({...transactions.find(tx => tx.id==="depositA"),id:"other",monto:100000,
              project:"Otro proyecto",proyecto:"Otro proyecto"});
          renderAll();
        }''')
        z.locator('[data-expense="work"]').click()
        z.locator('input[name=payer][value=frank]').check()
        z.locator('#repayment-amount').fill('150000')
        assert z.locator('#repayment-source').is_visible()
        assert z.locator('#repayment-submit').is_disabled()
        z.locator('#repayment-source').select_option("Otro proyecto")
        assert z.locator('#repayment-submit').is_disabled()
        z.locator('#repayment-source').select_option("Infinity")
        assert z.locator('#repayment-submit').is_enabled()
        z.evaluate('transactions.find(tx => tx.id==="work").monto=2000000;renderAll()')
        assert z.locator('#repayment-submit').is_disabled()
        z.locator('#repayment-cancel').click()
        assert z.evaluate('window.__writes.length') == writes+2
        assert not errors,errors
        print('Only pending contributions, cancel, partial payment and final payment from two accounts: passed')
        browser.close()
finally:
    server.shutdown()
