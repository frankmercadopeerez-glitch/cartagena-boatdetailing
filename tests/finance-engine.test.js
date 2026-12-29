const assert = require("assert");
const engine = require("../js/finance-engine.js");

function calculate(events, opening, openingProjects) {
  return engine.calculate({
    transactions: events,
    opening: opening || engine.OPENING_STATE,
    openingProjects,
  });
}

function event(type, values) {
  return engine.makeEvent(type, Object.assign({ fecha: "2026-07-17", hora: "09:00" }, values));
}

function assertValid(state) {
  assert.equal(state.validation.valid, true, JSON.stringify(state.validation.errors));
  Object.values(state.validation.checks).forEach((check) => assert.equal(check.valid, true));
}

// La apertura oficial se conserva, incluyendo los redondeos visibles de la UI.
{
  const state = calculate([]);
  assert.equal(state.totalIncome, 21429510);
  assert.equal(state.totalExpenses, 11703959);
  assert.equal(state.profitTotal, 9725551);
  assert.equal(state.capitalActive, 820000);
  assert.equal(state.workingCapitalActive, 5302137);
  assert.equal(Math.round(state.capital.frank), 2651069);
  assert.equal(Math.round(state.capital.cristian), 2651069);
  assert.equal(state.profitAvailable.frank, 0);
  assert.equal(state.profitAvailable.cristian, 0);
  assertValid(state);
}

// La apertura incluye todo hasta la transferencia de igualacion. Los eventos
// anteriores o de ese mismo minuto se conservan fuera del libro nuevo.
{
  const state = calculate([
    event("income", {
      fecha: "2026-07-12",
      hora: "19:01",
      project: "Orchid",
      receptor: "Frank",
      monto: 1495000,
    }),
    event("income", {
      fecha: "2026-07-12",
      hora: "19:03",
      project: "Orchid",
      receptor: "Cristian",
      monto: 1495000,
    }),
  ]);
  assertValid(state);
  assert.equal(state.totalIncome, engine.OPENING_STATE.totalIncome + 1495000);
  assert.equal(state.cash, engine.OPENING_STATE.cash + 1495000);
  assert.equal(state.balanceByPartner.frank, engine.OPENING_STATE.capital.frank);
  assert.equal(
    state.balanceByPartner.cristian,
    engine.OPENING_STATE.capital.cristian + 1495000,
  );
}

// Aporte, ingreso y gasto: ingresos y gastos actualizan el saldo del socio
// correspondiente, mientras el capital solo cambia con el aporte.
{
  const state = calculate([
    event("capital_contribution", { project: "Orchid", responsible: "Frank", monto: 1500000 }),
    event("income", { project: "Orchid", receptor: "Frank", monto: 5000000 }),
    event("expense", { project: "Orchid", responsible: "Frank", monto: 2000000 }),
  ]);
  assertValid(state);
  assert.equal(state.capital.frank, 4151068.5);
  assert.equal(state.capital.cristian, 2651068.5);
  assert.equal(state.profitAvailable.frank, 0);
  assert.equal(state.profitAvailable.cristian, 0);
  assert.equal(state.cash, 9802137);
  assert.equal(state.totalIncome, 26429510);
  assert.equal(state.totalExpenses, 13703959);
  assert.equal(state.balanceByPartner.frank, 4151068.5 + 5000000 - 2000000);
  assert.equal(state.balanceByPartner.cristian, 2651068.5);
  assert.equal(state.workingCapital.frank, 4151068.5 + 5000000 - 2000000);
  assert.equal(state.workingCapital.cristian, 2651068.5);
}

// El receptor de una entrada ve el aumento de su cuenta inmediatamente; al
// cerrar, la entrada pendiente se convierte en profit y no se duplica.
{
  const before = calculate([]);
  const open = calculate([
    event("income", { project: "Recepcion", receptor: "Cristian", monto: 1500000 }),
  ]);
  assertValid(open);
  assert.equal(open.balanceByPartner.frank, before.balanceByPartner.frank);
  assert.equal(open.balanceByPartner.cristian, before.balanceByPartner.cristian + 1500000);
  const closed = calculate([
    event("income", { project: "Recepcion", receptor: "Cristian", monto: 1500000 }),
    event("project_close", { id: "cierre-recepcion", project: "Recepcion" }),
  ]);
  assertValid(closed);
  assert.equal(closed.partnerIncome.cristian, 1500000);
  assert.equal(
    closed.balanceByPartner.cristian,
    open.balanceByPartner.cristian,
  );
}

// Una entrada historica puede asignarse a un socio sin duplicar los totales
// globales ni el balance del proyecto.
{
  const state = calculate(
    [
      event("legacy_income_allocation", {
        project: "Orchid",
        receptor: "Frank",
        monto: 1495000,
      }),
    ],
    engine.OPENING_STATE,
    {
      Orchid: {
        income: 1495000,
        expenses: 675000,
        legacyCapital: 820000,
        capital: { frank: 410000, cristian: 410000 },
      },
    },
  );
  assertValid(state);
  assert.equal(state.totalIncome, engine.OPENING_STATE.totalIncome);
  assert.equal(state.projects.Orchid.income, 1495000);
  assert.equal(state.partnerIncome.frank, 1495000);
}

// Cierre: clasifica la utilidad sin mover el dinero entre socios.
{
  const movements = [
    event("capital_contribution", { id: "aporte-orchid", project: "Orchid", responsible: "Frank", monto: 1500000 }),
    event("income", { project: "Orchid", receptor: "Cristian", monto: 5000000 }),
    event("expense", { project: "Orchid", responsible: "Cristian", monto: 2000000 }),
  ];
  const beforeClose = calculate(movements);
  const state = calculate([
    ...movements,
    event("project_close", { id: "cierre-orchid", project: "Orchid" }),
  ]);
  assertValid(state);
  assert.equal(state.capitalActive, 820000);
  assert.equal(state.capital.frank, 4151068.5);
  assert.equal(state.profitAvailable.frank, 0);
  assert.equal(state.profitAvailable.cristian, 0);
  assert.equal(state.balanceByPartner.frank, 4151068.5);
  assert.equal(state.balanceByPartner.cristian, 5651068.5);
  assert.deepEqual(state.balanceByPartner, beforeClose.balanceByPartner);
  assert.equal(state.profitTotal, 12725551);
  assert.equal(state.projects.Orchid.closed, true);
  assert.equal(state.projects.Orchid.profit, 3000000);
  assert.deepEqual(state.projects.Orchid.closeSnapshot.settlement, {
    from: "cristian",
    to: "frank",
    amount: 750000,
  });
}

// El primer pago de Orchid ya pertenece al saldo de apertura. El saldo final
// posterior completa el proyecto sin volver a sumar el primer pago a la caja.
{
  const state = calculate(
    [
      event("income", {
        project: "Bote ORCHID",
        receptor: "Frank",
        monto: 1495000,
      }),
      event("expense", {
        project: "Bote ORCHID",
        responsible: "Cristian",
        monto: 500000,
      }),
      event("project_close", {
        project: "Bote ORCHID",
      }),
    ],
    engine.OPENING_STATE,
    {
      "Bote ORCHID": {
        income: 1495000,
        expenses: 675000,
        capital: { frank: 410000, cristian: 410000 },
        legacyCapital: 820000,
      },
    },
  );
  assertValid(state);
  assert.equal(state.projects["Bote ORCHID"].income, 2990000);
  assert.equal(state.projects["Bote ORCHID"].expenses, 1175000);
  assert.equal(state.projects["Bote ORCHID"].profit, 1815000);
  assert.equal(state.totalIncome, engine.OPENING_STATE.totalIncome + 1495000);
  assert.equal(state.profitTotal, engine.OPENING_STATE.profitTotal + 995000);
}

// Un proyecto que cruza el corte conserva sus anticipos y gastos anteriores
// cuando recibe el saldo final y se cierra bajo el motor nuevo.
{
  const state = calculate(
    [
      event("income", {
        project: "Bote Musiquita",
        receptor: "Frank",
        monto: 1200000,
      }),
      event("expense", {
        project: "Bote Musiquita",
        responsible: "Frank",
        monto: 350000,
      }),
      event("project_close", {
        project: "Bote Musiquita",
      }),
    ],
    engine.OPENING_STATE,
    {
      "Bote Musiquita": {
        income: 1000000,
        expenses: 530000,
        capital: { frank: 470000, cristian: 0 },
        legacyCapital: 470000,
      },
    },
  );
  assertValid(state);
  assert.equal(state.projects["Bote Musiquita"].income, 2200000);
  assert.equal(state.projects["Bote Musiquita"].expenses, 880000);
  assert.equal(state.projects["Bote Musiquita"].profit, 1320000);
}

// Un evento antiguo de reapertura nunca revierte un cierre definitivo.
{
  const state = calculate([
    event("project_close", { id: "cierre-definitivo", project: "Orchid" }),
    event("project_reopen", {
      project: "Orchid",
      reversalOf: "cierre-definitivo",
    }),
  ]);
  assertValid(state);
  assert.equal(state.projects.Orchid.closed, true);
}

// El cierre no intenta igualar bolsas historicas de profit.
{
  const opening = {
    asOf: "2026-07-16",
    cash: 1000,
    totalIncome: 0,
    totalExpenses: 0,
    profitTotal: 100,
    capitalActive: 1000,
    capital: { frank: 1000, cristian: 0 },
    profitAvailable: { frank: 100, cristian: 0 },
  };
  const state = calculate([
    event("capital_contribution", { project: "Equalize", responsible: "Frank", monto: 1000 }),
    event("project_close", { project: "Equalize" }),
  ], opening);
  assertValid(state);
  assert.equal(state.capitalActive, 1000);
  assert.equal(state.profitAvailable.frank, 100);
  assert.equal(state.profitAvailable.cristian, 0);
}

// Los gastos de un proyecto cerrado afectan su profit, pero no el capital de
// trabajo de los proyectos que siguen activos.
{
  const state = calculate(
    [
      event("expense", {
        id: "mano-obra-orchid",
        project: "Bote ORCHID",
        responsible: "Cristian",
        receptor: "Cristian",
        categoria: "Mano de Obra",
        tipo: "gasto",
        monto: 500000,
        hora: "12:00",
      }),
      event("project_close", {
        id: "cierre-orchid-con-gasto",
        project: "Bote ORCHID",
        hora: "23:59",
      }),
    ],
    engine.OPENING_STATE,
    {
      "Bote ORCHID": {
        income: 1495000,
        expenses: 675000,
        capital: { frank: 410000, cristian: 410000 },
        legacyCapital: 820000,
      },
    },
  );
  assertValid(state);
  assert.equal(state.projects["Bote ORCHID"].profit, 320000);
  assert.equal(state.workingCapitalActive, 4802137);
  assert.equal(state.activePartnerExpenses.cristian, 500000);
}

// Retiro de profit: solo toca caja y el profit del socio que retira.
{
  const opening = Object.assign({}, engine.OPENING_STATE, {
    profitTotal: 500000,
    profitAvailable: { frank: 500000, cristian: 0 },
  });
  const before = calculate([], opening);
  const state = calculate(
    [event("profit_withdrawal", { responsible: "Frank", monto: 500000 })],
    opening,
  );
  assertValid(state);
  assert.equal(state.profitAvailable.frank, before.profitAvailable.frank - 500000);
  assert.equal(state.profitAvailable.cristian, before.profitAvailable.cristian);
  assert.equal(state.capital.frank, before.capital.frank);
  assert.equal(state.cash, before.cash - 500000);
}

// Un retiro puede salir del dinero total de la cuenta aunque no exista profit
// individual disponible; el saldo baja sin tocar el capital de los proyectos.
{
  const opening = {
    asOf: "2026-07-12",
    asOfTime: "19:02",
    cash: 1000,
    totalIncome: 0,
    totalExpenses: 0,
    profitTotal: 0,
    capitalActive: 0,
    capital: { frank: 1000, cristian: 0 },
    profitAvailable: { frank: 0, cristian: 0 },
  };
  const state = calculate(
    [event("profit_withdrawal", { responsible: "Frank", monto: 600 })],
    opening,
  );
  assertValid(state);
  assert.equal(state.cash, 400);
  assert.equal(state.profitAvailable.frank, 0);
  assert.equal(state.workingCapital.frank, 400);
  assert.equal(state.balanceByPartner.frank, 400);
}

// Un retiro en COP puede agotar exactamente el saldo mostrado, sin que el
// peso compartido de la apertura quede disponible para ambos socios.
{
  const opening = {
    asOf: "2026-09-19", cash: 1657031,
    capital: { frank: 951900.5, cristian: 705130.5 },
  };
  const withdrawal = event("profit_withdrawal", {
    fecha: "2026-09-20", hora: "20:18", responsible: "Cristian", monto: 705131,
  });
  const paid = calculate([withdrawal], opening);
  assertValid(paid);
  assert.deepStrictEqual(engine.wholePesoBalances(paid.balanceByPartner), { frank: 951900, cristian: 0 });
  assert.equal(paid.cash, 951900);
  const later = calculate([withdrawal,
    event("income", { fecha: "2026-10-26", project: "A", receptor: "Cristian", monto: 700000 }),
  ], opening);
  assertValid(later);
  assert.deepStrictEqual(engine.wholePesoBalances(later.balanceByPartner), { frank: 951900, cristian: 700000 });
  assert.equal(later.cash, 1651900);
  for (const override of [{ monto: 705132 }, { monto: 705130.51 }, { responsible: "Frank", monto: 951901 }]) {
    const rejected = calculate([{ ...withdrawal, ...override }], opening);
    assert.equal(rejected.validation.errors[0].code, "ACCOUNT_INSUFFICIENT");
    assert.equal(rejected.cash, opening.cash);
  }
  const extra = calculate([withdrawal, { ...withdrawal, hora: "20:19", monto: 1 }], opening);
  assert.equal(extra.validation.errors[0].code, "ACCOUNT_INSUFFICIENT");
  assert.equal(extra.cash, paid.cash);
}

// Equilibrio: mueve exclusivamente capital y no cambia caja ni profit.
{
  const before = calculate([]);
  const state = calculate([
    event("capital_transfer", { from: "Frank", to: "Cristian", monto: 100000 }),
  ]);
  assertValid(state);
  assert.equal(state.capital.frank, before.capital.frank - 100000);
  assert.equal(state.capital.cristian, before.capital.cristian + 100000);
  assert.equal(state.cash, before.cash);
  assert.equal(state.profitTotal, before.profitTotal);
  assert.deepEqual(state.profitAvailable, before.profitAvailable);
}

// El par de documentos de una transferencia representa un solo movimiento.
{
  const before = calculate([]);
  const state = calculate([
    event("capital_transfer", {
      id: "transfer-from",
      from: "Frank",
      to: "Cristian",
      motorDirection: "from",
      monto: 100000,
    }),
    event("capital_transfer", {
      id: "transfer-to",
      from: "Frank",
      to: "Cristian",
      motorDirection: "to",
      monto: 100000,
    }),
  ]);
  assertValid(state);
  assert.equal(state.capital.frank, before.capital.frank - 100000);
  assert.equal(state.capital.cristian, before.capital.cristian + 100000);
}

// Varios proyectos y operaciones consecutivas no se cruzan entre si.
{
  const state = calculate([
    event("capital_contribution", { project: "A", responsible: "Frank", monto: 461000 }),
    event("capital_contribution", { project: "B", responsible: "Cristian", monto: 300000 }),
    event("income", { project: "A", receptor: "Frank", monto: 1000000 }),
    event("expense", { project: "B", responsible: "Cristian", monto: 100000 }),
  ]);
  assertValid(state);
  assert.equal(state.projects.A.income, 1000000);
  assert.equal(state.projects.B.expenses, 100000);
  assert.equal(state.capital.frank, engine.OPENING_STATE.capital.frank + 461000);
  assert.equal(state.capital.cristian, engine.OPENING_STATE.capital.cristian + 300000);
}

// Regresion del bug de doble division: 922000 se reparte en 461000 + 461000,
// nunca en aproximadamente 231000 + 231000.
{
  const opening = {
    asOf: "2026-07-16",
    cash: 0,
    totalIncome: 0,
    totalExpenses: 0,
    profitTotal: 0,
    capitalActive: 0,
    capital: { frank: 0, cristian: 0 },
    profitAvailable: { frank: 0, cristian: 0 },
  };
  const state = calculate([
    event("capital_contribution", { project: "Bug 922", responsible: "Frank", monto: 461000 }),
    event("capital_contribution", { project: "Bug 922", responsible: "Cristian", monto: 461000 }),
  ], opening);
  assertValid(state);
  assert.equal(state.capitalActive, 922000);
  assert.equal(state.capital.frank, 461000);
  assert.equal(state.capital.cristian, 461000);
}

// Un proyecto historico puede abrirse como ejemplo sin cambiar el estado
// global de apertura; su cierre queda disponible para las nuevas operaciones.
{
  const opening = {
    asOf: "2026-07-16",
    cash: 820000,
    totalIncome: 1495000,
    totalExpenses: 675000,
    profitTotal: 820000,
    capitalActive: 820000,
    capital: { frank: 410000, cristian: 410000 },
    profitAvailable: { frank: 0, cristian: 0 },
  };
  const state = calculate(
    [event("project_close", { project: "Bote ORCHID" })],
    opening,
    {
      "Bote ORCHID": {
        income: 1495000,
        expenses: 675000,
        capital: { frank: 410000, cristian: 410000 },
        legacyCapital: 820000,
      },
    },
  );
  assertValid(state);
  assert.equal(state.projects["Bote ORCHID"].closed, true);
  assert.equal(state.capitalActive, 0);
  assert.equal(state.profitAvailable.frank, 0);
  assert.equal(state.profitAvailable.cristian, 0);
  assert.equal(state.profitTotal, opening.profitTotal);
}

// Una compra general puede quedar sin proyecto y solo afecta al socio que paga.
{
  const before = calculate([]);
  const state = calculate([event("expense", { responsible: "Frank", monto: 1000, project: "" })]);
  assertValid(state);
  assert.equal(state.cash, before.cash - 1000);
  assert.equal(state.totalExpenses, before.totalExpenses + 1000);
  assert.equal(state.capital.frank, before.capital.frank);
  assert.equal(state.capital.cristian, before.capital.cristian);
  assert.equal(state.profitAvailable.frank, before.profitAvailable.frank);
  assert.equal(state.balanceByPartner.frank, before.balanceByPartner.frank - 1000);
  assert.equal(state.balanceByPartner.cristian, before.balanceByPartner.cristian);
}

// Una transaccion fechada el mismo dia de apertura tambien actualiza el saldo
// del responsable.
{
  const before = calculate([]);
  const state = calculate([
    event("expense", {
      fecha: "2026-07-16",
      responsible: "Cristian",
      monto: 2500,
      project: "",
    }),
  ]);
  assertValid(state);
  assert.equal(state.balanceByPartner.cristian, before.balanceByPartner.cristian - 2500);
  assert.equal(state.workingCapital.cristian, before.workingCapital.cristian - 2500);
}

// Archivar conserva el documento para auditoria, pero lo excluye de las cuentas.
{
  const before = calculate([]);
  const state = calculate([
    event("expense", {
      responsible: "Frank",
      monto: 195000,
      project: "Yate Haya",
      archived: true,
      archivedAt: Date.now(),
    }),
  ]);
  assertValid(state);
  assert.equal(state.eventCount, 0);
  assert.equal(state.cash, before.cash);
  assert.equal(state.totalExpenses, before.totalExpenses);
  assert.equal(state.balanceByPartner.frank, before.balanceByPartner.frank);
}

// Un error historico no bloquea un proyecto nuevo, pero un movimiento nuevo
// dirigido a un proyecto cerrado sigue siendo invalido.
{
  const previousState = {
    validation: {
      errors: [{ code: "PROJECT_CLOSED", eventId: "old-expense" }],
    },
  };
  const newProjectState = {
    validation: {
      errors: [{ code: "PROJECT_CLOSED", eventId: "old-expense" }],
    },
  };
  assert.equal(
    engine.findBlockingValidationError(previousState, newProjectState, ["new-income"]),
    null,
  );

  const closedProjectState = {
    validation: {
      errors: [
        { code: "PROJECT_CLOSED", eventId: "old-expense" },
        { code: "PROJECT_CLOSED", eventId: "new-income", message: "Proyecto cerrado" },
      ],
    },
  };
  assert.equal(
    engine.findBlockingValidationError(previousState, closedProjectState, ["new-income"])
      .message,
    "Proyecto cerrado",
  );
}

// Reproduccion completa: un gasto historico posterior a un cierre conserva su
// alerta, pero no impide registrar ingresos en un proyecto diferente.
{
  const oldEvents = [
    event("project_close", { id: "old-close", project: "Proyecto Antiguo", hora: "09:00" }),
    event("expense", {
      id: "old-expense",
      project: "Proyecto Antiguo",
      responsible: "Cristian",
      monto: 50000,
      hora: "10:00",
    }),
  ];
  const previousState = calculate(oldEvents);
  assert.equal(previousState.validation.valid, false);

  const newProjectState = calculate([
    ...oldEvents,
    event("income", {
      id: "new-income",
      project: "Proyecto Completamente Nuevo",
      receptor: "Frank",
      monto: 300000,
      hora: "11:00",
    }),
  ]);
  assert.equal(
    engine.findBlockingValidationError(previousState, newProjectState, ["new-income"]),
    null,
  );

  const closedProjectState = calculate([
    ...oldEvents,
    event("income", {
      id: "new-closed-income",
      project: "Proyecto Antiguo",
      receptor: "Frank",
      monto: 300000,
      hora: "11:00",
    }),
  ]);
  assert.equal(
    engine.findBlockingValidationError(previousState, closedProjectState, [
      "new-closed-income",
    ]).code,
    "PROJECT_CLOSED",
  );
}

// Solo los nombres historicos exactos apuntan al Orchid cerrado. Un nombre con
// sufijo representa un proyecto nuevo e independiente.
{
  assert.equal(engine.canonicalProjectName("Orchid"), "Bote ORCHID");
  assert.equal(engine.canonicalProjectName("  bote orchid  "), "Bote ORCHID");
  assert.equal(engine.canonicalProjectName("Bote Orchid 2.0"), "Bote Orchid 2.0");
  assert.equal(engine.projectId("Bote Orchid 2.0"), "bote-orchid-2-0");
  assert.equal(engine.projectId("Yate Háya"), "yate-haya");
  const state = calculate([
    event("project_close", { project: "Bote ORCHID", hora: "09:00" }),
    event("income", {
      project: "Bote Orchid 2.0",
      receptor: "Frank",
      monto: 500000,
      hora: "10:00",
    }),
  ]);
  assertValid(state);
  assert.equal(state.projects["Bote ORCHID"].closed, true);
  assert.equal(state.projects["Bote Orchid 2.0"].closed, false);
  assert.equal(state.projects["Bote Orchid 2.0"].income, 500000);
}

// Capital personal: gasto una sola vez, deuda al pagador y caja empresarial intacta.
{
  const opening = { asOf: "2026-07-12", cash: 0, capital: { frank: 0, cristian: 0 } };
  const paid = event("expense", { id: "personal", hora: "09:00", project: "Nuevo", responsible: "Frank", monto: 200000, fundingSource: "personal" });
  const income = event("income", { hora: "10:00", project: "Nuevo", receptor: "Cristian", monto: 1000000 });
  const close = event("project_close", { hora: "11:00", project: "Nuevo" });
  const repay = event("personal_repayment", { hora: "12:00", responsible: "Cristian", beneficiary: "Frank", monto: 200000 });
  const expenseOnly = calculate([paid], opening);
  assertValid(expenseOnly);
  assert.equal(expenseOnly.cash, 0);
  assert.equal(expenseOnly.personalDue.frank, 200000);
  assert.equal(expenseOnly.balanceByPartner.frank, 0);
  const pending = calculate([paid, income, close], opening);
  assertValid(pending);
  assert.equal(pending.cash, 1000000);
  assert.equal(pending.profitTotal, 800000);
  assert.deepEqual(pending.projects.Nuevo.closeSnapshot.settlement, { from: "cristian", to: "frank", amount: 600000 });
  assert.deepEqual(pending.settlement, { from: "cristian", to: "frank", amount: 600000 });
  assert.equal(pending.personalDueTotal, 200000);
  const settled = calculate([paid, income, close, repay], opening);
  assertValid(settled);
  assert.equal(settled.personalDueTotal, 0);
  assert.equal(settled.cash, 800000);
  assert.equal(settled.cash / 2, 400000);
  assert.equal(settled.totalExpenses, 200000);
  assert.equal(settled.profitTotal, 800000);
  assert.deepEqual(settled.balanceByPartner, { frank: 0, cristian: 800000 });
  const distributed = calculate([paid, income, close, repay,
    event("capital_transfer", { hora: "13:00", from: "Cristian", to: "Frank", monto: 400000 }),
  ], opening);
  assertValid(distributed);
  assert.deepEqual(distributed.balanceByPartner, { frank: 400000, cristian: 400000 });
  const general = calculate([{ ...paid, project: "" }], opening);
  assertValid(general);
  assert.equal(general.profitTotal, -200000);
  assert.equal(general.cash, 0);
  assert.equal(general.personalDue.frank, 200000);
  const partial = calculate([paid, income, { ...repay, monto: 50000 }], opening);
  assertValid(partial);
  assert.equal(partial.personalDue.frank, 150000);
  for (const bad of [
    { ...repay, monto: 200001 },
    { ...repay, beneficiary: "Cristian" },
    { ...repay, responsible: "Frank" },
    { ...repay, beneficiary: "nadie" },
  ]) {
    const rejected = calculate([paid, income, bad], opening);
    assert.equal(rejected.validation.valid, false);
    assert.equal(rejected.cash, 1000000);
    assert.equal(rejected.personalDueTotal, 200000);
  }
  assert.equal(calculate([paid, repay], opening).validation.valid, false);
  assert.equal(calculate([income, repay], opening).validation.valid, false);
  assert.equal(calculate([paid, income, repay, { ...repay, hora: "13:00" }], opening).validation.valid, false);
  const both = calculate([paid, { ...paid, id: "other", responsible: "Cristian", monto: 70000 }], opening);
  assertValid(both);
  assert.deepEqual(both.personalDue, { frank: 200000, cristian: 70000 });
  const edited = calculate([{ ...paid, fundingSource: "company" }, income], opening);
  assertValid(edited);
  assert.equal(edited.personalDueTotal, 0);
  assert.equal(edited.cash, 800000);
  const archived = calculate([{ ...paid, archived: true }, income], opening);
  assertValid(archived);
  assert.equal(archived.personalDueTotal, 0);

  // One transfer combines the entire refund with half the shared profit.
  const combinedTransfer = event("capital_transfer", { hora: "12:00", from: "Cristian", to: "Frank", monto: 600000 });
  const combined = calculate([paid, income, close, combinedTransfer], opening);
  assertValid(combined);
  assert.deepEqual(combined.balanceByPartner, { frank: 600000, cristian: 400000 });
  assert.equal(combined.settlement, null);
  assert.equal(combined.cash, 1000000);
  // Replaying stored events cannot repeat the reimbursement.
  assert.deepEqual(calculate([paid, income, close, combinedTransfer], opening).settlement, null);
  const withdrawal = event("profit_withdrawal", { hora: "13:00", responsible: "Frank", monto: 600000, settlementVersion: 2 });
  const withdrawn = calculate([paid, income, close, combinedTransfer, withdrawal], opening);
  assertValid(withdrawn);
  assert.equal(withdrawn.personalDue.frank, 0);
  assert.equal(withdrawn.personalReturned.frank, 200000);
  assert.equal(withdrawn.profitTaken.frank, 400000);
  assert.equal(withdrawn.settlement, null);
  const early = calculate([paid, income, event("profit_withdrawal", { hora: "11:00", responsible: "Cristian", monto: 100000, settlementVersion: 2 })], opening);
  assertValid(early);
  assert.deepEqual(early.settlement, { from: "cristian", to: "frank", amount: 600000 });
  const shortage = calculate([paid, { ...income, monto: 100000 }], opening);
  assertValid(shortage);
  assert.deepEqual(shortage.settlement, { from: "cristian", to: "frank", amount: 100000 });
  assert.equal(expenseOnly.settlement, null);
  const reversed = calculate([{ ...paid, responsible: "Cristian" }, { ...income, receptor: "Frank" }], opening);
  assertValid(reversed);
  assert.deepEqual(reversed.settlement, { from: "frank", to: "cristian", amount: 600000 });
  const bothFunded = calculate([paid, { ...paid, id: "c", responsible: "Cristian", monto: 100000 }, income], opening);
  assertValid(bothFunded);
  assert.deepEqual(bothFunded.settlement, { from: "cristian", to: "frank", amount: 550000 });
}

// Los cruces ya conciliados en septiembre y octubre siguen intactos.
{
  const openingWithFunds = {
    asOf: "2026-09-19",
    cash: 1000000,
    capital: { frank: 1000000, cristian: 0 },
  };
  const advertising = event("expense", {
    fecha: "2026-09-20",
    project: "",
    responsible: "Frank",
    monto: 200000,
    fundingSource: "personal",
    categoria: "Publicidad",
  });
  const reimbursedImmediately = calculate([advertising], openingWithFunds);
  assertValid(reimbursedImmediately);
  assert.equal(reimbursedImmediately.personalDue.frank, 0);
  assert.equal(reimbursedImmediately.personalReturned.frank, 200000);
  assert.equal(reimbursedImmediately.cash, 800000);
  assert.equal(reimbursedImmediately.balanceByPartner.frank, 800000);

  const openingWithoutFunds = {
    asOf: "2026-09-19",
    cash: 0,
    capital: { frank: 0, cristian: 0 },
  };
  const pending = calculate([advertising], openingWithoutFunds);
  assertValid(pending);
  assert.equal(pending.personalDue.frank, 200000);
  assert.equal(pending.balanceByPartner.frank, 0);

  const incomeToFrank = event("income", {
    fecha: "2026-09-21",
    hora: "10:00",
    project: "Nuevo",
    receptor: "Frank",
    monto: 1000000,
  });
  const reimbursedFromIncome = calculate(
    [advertising, incomeToFrank],
    openingWithoutFunds,
  );
  assertValid(reimbursedFromIncome);
  assert.equal(reimbursedFromIncome.personalDue.frank, 0);
  assert.equal(reimbursedFromIncome.cash, 800000);
  assert.equal(reimbursedFromIncome.balanceByPartner.frank, 800000);

  const incomeToCristian = { ...incomeToFrank, receptor: "Cristian" };
  const beforeTransfer = calculate(
    [advertising, incomeToCristian],
    openingWithoutFunds,
  );
  assertValid(beforeTransfer);
  assert.deepEqual(beforeTransfer.settlement, {
    from: "cristian",
    to: "frank",
    amount: 600000,
  });
  const transferred = calculate(
    [
      advertising,
      incomeToCristian,
      event("capital_transfer", {
        fecha: "2026-09-21",
        hora: "11:00",
        from: "Cristian",
        to: "Frank",
        monto: 600000,
      }),
    ],
    openingWithoutFunds,
  );
  assertValid(transferred);
  assert.equal(transferred.personalDue.frank, 0);
  assert.equal(transferred.cash, 800000);
  assert.deepEqual(transferred.balanceByPartner, { frank: 400000, cristian: 400000 });
  assert.equal(transferred.settlement, null);
}

// Desde noviembre los anticipos personales no consumen la caja de la empresa.
{
  const opening = {
    asOf: "2026-10-31", cash: 2000000,
    capital: { frank: -100000, cristian: 2100000 },
  };
  const personal = (fecha, project, responsible, monto) =>
    event("expense", { fecha, project, responsible, monto, fundingSource: "personal" });
  const base = [
    personal("2026-11-01", "A", "Frank", 200000),
    event("income", { fecha: "2026-11-02", project: "B", receptor: "Frank", monto: 900000 }),
    event("expense", { fecha: "2026-11-03", project: "B", responsible: "Cristian", monto: 100000 }),
    personal("2026-11-04", "C", "Cristian", 4000000),
    personal("2026-12-01", "C", "Frank", 1000000),
  ];
  const before = calculate(base, opening);
  assertValid(before);
  assert.equal(before.cash, 2800000);
  assert.equal(before.projects.C.expenses, 5000000);
  const today = { fecha: "2026-12-02", project: "D" };
  const costs = [100000, 200000, 150000].map((monto, i) =>
    event("expense", { ...today, createdAt: i + 1, responsible: "Frank", monto, fundingSource: "company" }));
  const receipt = event("income", { ...today, createdAt: 4, receptor: "Frank", monto: 1500000 });
  const records = [...base, ...costs, receipt];
  const pending = calculate(records, opening);
  for (const state of [pending, calculate([...base, ...costs, { ...receipt, hora: "08:00" }], opening)]) {
    assertValid(state);
    assert.equal(state.cash, 3850000);
    assert.equal(state.cash, state.workingCapitalActive);
    assert.equal(state.balanceByPartner.frank - before.balanceByPartner.frank, 1050000);
    assert.equal(state.balanceByPartner.cristian, before.balanceByPartner.cristian);
    assert.deepEqual(state.personalDue, { frank: 1200000, cristian: 4000000 });
    assert.equal(state.personalRepaid, 0);
    assert.deepEqual(state.settlement, { from: "cristian", to: "frank", amount: 75000 });
  }

  const transfer = event("capital_transfer", { fecha: "2026-12-03", ...pending.settlement });
  const moved = calculate([...records, transfer], opening);
  assertValid(moved);
  assert.equal(moved.settlement, null);
  assert.equal(moved.cash, pending.cash);
  assert.deepEqual(moved.personalDue, pending.personalDue);
  const withdrawal = event("profit_withdrawal", { fecha: "2026-12-03", responsible: "Frank", monto: 200000 });
  const withdrawn = calculate([...records, withdrawal], opening);
  assertValid(withdrawn);
  assert.deepEqual(withdrawn.personalDue, pending.personalDue);
  assert.equal(withdrawn.profitTaken.frank, 200000);
  const repayment = event("personal_repayment", {
    fecha: "2026-12-03", responsible: "Frank", beneficiary: "Frank", monto: 500000,
  });
  const repaid = calculate([...records, repayment], opening);
  assertValid(repaid);
  assert.equal(repaid.balanceByPartner.frank, pending.balanceByPartner.frank - 500000);
  assert.equal(repaid.cash, pending.cash - 500000);
  assert.equal(repaid.personalReturned.frank, 500000);
  assert.deepEqual(repaid.personalDue, { frank: 700000, cristian: 4000000 });
  assert.equal(repaid.totalExpenses, pending.totalExpenses);
  assert.equal(repaid.profitTotal, pending.profitTotal);
  assert.deepEqual(calculate([...records, { ...repayment, archived: true }], opening), pending);
}

// Un saldo que no pudo liquidarse en octubre tampoco se cobra en noviembre.
{
  const state = calculate([
    event("expense", { fecha: "2026-10-31", responsible: "Cristian", monto: 30000, fundingSource: "personal" }),
    event("income", { fecha: "2026-11-01", project: "Nuevo", receptor: "Cristian", monto: 120000 }),
    event("project_close", { fecha: "2026-11-02", project: "Nuevo" }),
  ], { asOf: "2026-10-01", cash: 0 });
  assertValid(state);
  assert.equal(state.personalDue.cristian, 30000);
  assert.equal(state.balanceByPartner.cristian, 120000);
  assert.equal(state.cash, 120000);
  assert.equal(state.settlement.amount, 60000);
}

// Same jobs, two possible funding assignments. A deficit does not free cash.
{
  const opening = { asOf: "2026-10-01", cash: 1035131, capital: { frank: 330000, cristian: 705131 } };
  const job = (type, project, partner, monto, data) => event(type, {
    fecha: "2026-11-19", project, monto, receptor: partner, responsible: partner, ...data,
  });
  const entries = [
    job("income", "A", "Cristian", 2500000),
    job("expense", "A", "Cristian", 1000000),
    job("expense", "A", "Frank", 190000),
    job("expense", "A", "Frank", 600000, { fundingSource: "personal" }),
    job("expense", "Loss", "Frank", 140000),
    job("expense", "Personal", "Cristian", 11500000, { fundingSource: "personal" }),
    job("expense", "Open", "Frank", 434000),
    job("income", "Open", "Frank", 1500000),
    job("expense", "Open", "Frank", 114100),
    job("income", "B", "Frank", 1000000),
    job("expense", "B", "Frank", 150000),
    job("expense", "B", "Frank", 150000),
    job("profit_withdrawal", "", "Frank", 700000),
    event("project_close", { project: "B", fecha: "2026-12-28" }),
  ];
  const original = calculate(entries.concat(
    job("expense", "B", "Cristian", 350000),
    job("profit_withdrawal", "B", "Cristian", 350000),
  ), opening);
  assertValid(original);
  assert.deepStrictEqual(original.cashAllocation, { reserved: 2451900, unassigned: 5131 });
  const corrected = entries.concat(
    job("expense", "B", "Cristian", 300000, { reserveProject: "A" }),
    job("profit_withdrawal", "B", "Cristian", 500000, { reserveProject: "A" }),
  );
  const s = calculate(corrected, opening);
  assertValid(s);
  assert.deepStrictEqual(s.balanceByPartner, { frank: 951900, cristian: 1405131 });
  assert.deepStrictEqual(s.cashAllocation, { reserved: 1651900, unassigned: 705131 });
  assert.equal(s.projects.A.funds.cristian, 700000);
  assert.equal(s.projects.A.expenses, 1790000);
  assert.equal(s.projects.B.profit, 400000);
  assert.equal(s.projects.B.closedOn, "2026-12-28");
  assert.equal(s.personalDue.frank, 600000);
  assert.equal(s.cash, 2357031);
  const closed = calculate(corrected.concat(
    event("project_close", { project: "Loss", fecha: "2026-12-27" }),
    event("project_close", { project: "Personal", fecha: "2026-12-27" }),
    job("income", "Open", "Frank", 100000, { archived: true }),
  ), opening);
  assertValid(closed);
  assert.deepStrictEqual(closed.cashAllocation, s.cashAllocation);
  assert.deepStrictEqual(closed.balanceByPartner, s.balanceByPartner);
  const repaid = calculate(corrected.concat(job("personal_repayment", "", "Cristian", 600000, {
    fecha:"2026-12-29", beneficiary:"Frank", reserveProject:"A",
  })), opening);
  assertValid(repaid);
  assert.deepStrictEqual(repaid.cashAllocation, { reserved: 1051900, unassigned: 705131 });
  assert.equal(repaid.personalDue.frank, 0);
  assert.equal(repaid.projects.A.expenses, s.projects.A.expenses);
  for (const [partner, fecha, value, code] of [
    ["Frank", "2026-12-01", 1, "RESERVE_INSUFFICIENT"],
    ["Cristian", "2026-11-18", 1, "RESERVE_UNAVAILABLE"],
    ["Cristian", "2026-12-01", 700001, "RESERVE_INSUFFICIENT"],
  ]) {
    const invalid = calculate(corrected.concat(job("expense", "Open", partner, value, {
      fecha, reserveProject: "A",
    })), opening);
    assert.equal(invalid.validation.errors[0].code, code);
    assert.equal(invalid.cash, s.cash);
  }
}

// Un cruce antiguo de un proyecto no salda otro. Se puede escoger un aporte
// posterior, abonarlo desde otra cuenta y completarlo sin duplicar el gasto.
{
  const personal = (id, project, fecha, monto) => event("expense", {
    id, project, fecha, monto, fundingSource: "personal", responsible: "Frank",
  });
  const opening = { asOf: "2026-07-12", cash: 1000000, capital: { frank: 1000000 } };
  const movements = [
    event("income", { id: "deposit", project: "Infinity", fecha: "2026-11-01", monto: 700000, receptor: "Cristian" }),
    personal("patio", "Shaula", "2026-11-02", 500000),
    personal("ariel", "Yago", "2026-11-05", 500000),
    personal("aseo", "Yago", "2026-11-18", 100000),
    personal("cables", "Shaula", "2026-12-23", 1000000),
    event("personal_repayment", { id: "old", project: "Yago", fecha: "2026-12-27", monto: 600000, responsible: "Frank", beneficiary: "Frank" }),
  ];
  const before = calculate(movements, opening);
  assertValid(before);
  assert.deepStrictEqual(before.pendingReimbursements.map(item => item.id), ["patio", "cables"]);
  const part = event("personal_repayment", {
    id: "part", reimbursementFor: "cables", project: "Shaula", fecha: "2026-12-28",
    monto: 700000, responsible: "Cristian", beneficiary: "frank", reserveProject: "Infinity",
  });
  const final = { ...part, id: "final", fecha: "2026-12-29", monto: 300000, responsible: "Frank", reserveProject: "" };
  const partial = calculate([...movements, part], opening);
  assertValid(partial);
  assert.deepStrictEqual(partial.pendingReimbursements.map(item => item.remaining), [500000, 300000]);
  assert.deepStrictEqual(partial.balanceByPartner, { frank: 400000, cristian: 0 });
  assert.equal(partial.cashAllocation.reserved, 0);
  const paid = calculate([final, ...movements, part], opening);
  assertValid(paid);
  assert.deepStrictEqual(paid.pendingReimbursements.map(item => item.id), ["patio"]);
  assert.deepStrictEqual(paid.balanceByPartner, { frank: 100000, cristian: 0 });
  assert.equal(paid.personalDueTotal, 500000);
  assert.equal(paid.totalExpenses, before.totalExpenses);
  assert.equal(paid.profitTotal, before.profitTotal);
  assert.equal(paid.projects.Shaula.funds.frank, 0);
  for (const invalid of [
    { monto: 300001 }, { reimbursementFor: "ariel" }, { reimbursementFor: "missing" }, { beneficiary: "Cristian" },
  ]) {
    const blocked = calculate([...movements, part, { ...final, ...invalid }], opening);
    assert.equal(blocked.validation.errors[0].code, "REIMBURSEMENT_UNAVAILABLE");
    assert.equal(blocked.cash, partial.cash);
    assert.deepEqual(blocked.pendingReimbursements, partial.pendingReimbursements);
  }
  const archived = calculate([...movements, part, { ...final, archived: true }], opening);
  assert.deepStrictEqual(archived.pendingReimbursements, partial.pendingReimbursements);
  const legacy = calculate([
    personal("before", "A", "2026-09-17", 100000),
    personal("automatic", "B", "2026-09-20", 150000),
    event("profit_withdrawal", { fecha: "2026-09-21", monto: 75000, responsible: "Frank" }),
  ], opening);
  assertValid(legacy);
  assert.deepStrictEqual(legacy.pendingReimbursements.map(item => [item.id, item.remaining]), [["before", 25000]]);
}

console.log("finance-engine: all tests passed");
