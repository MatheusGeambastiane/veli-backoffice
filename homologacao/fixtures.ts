// Only synthetic data. There is deliberately no network fallback.
function fixture(path: string) {
  const { pathname, searchParams: query } = new URL(path, "https://example.invalid");
  const scenario = document.body.dataset.scenario;
  const pending = scenario === "pending";
  const date = new Date().toISOString();
  const month = date.slice(0, 7);
  const empty =
    scenario === "empty" ||
    (!!query.get("month") && query.get("month") !== month) ||
    (query.get("start_date") ?? "") > date.slice(0, 10) ||
    (query.get("end_date") ?? "9999") < date.slice(0, 10);
  const amount = (n: number) => (empty ? 0 : n);
  const offer = {
    id: 1,
    name: "Inglês • Turma fictícia",
    price: "100.00",
    is_active: true,
    campaign: null,
    plan_type: "one_time",
    billing_options: [],
  };
  const payments = ["stripe", "abacatepay"].map((gateway, index) => ({
    id: index + 1,
    order: index + 1,
    gateway,
    gateway_charge_id: "demo-" + gateway,
    user: {
      id: index + 1,
      full_name: "Aluno Teste " + (index + 1),
      email: "teste" + index + "@example.invalid",
      phone: "",
      cpf: "",
    },
    offer,
    billing_method: index ? "pix" : "credit_card",
    payment_mode: "one_time",
    is_one_time: true,
    cycle_numbers: [],
    amount_gross: "100.00",
    fee_amount: index ? "2.00" : "5.00",
    amount_net: index ? "98.00" : "95.00",
    paid_at: date,
    status: "paid",
    created_at: date,
    updated_at: date,
  }));
  switch (pathname) {
    case "/dashboard/billing/summary/":
      return {
        totals: {
          total_billed_amount: amount(200),
          paid_payments_count: amount(2),
          paid_orders_count: amount(2),
          total_expenses_amount: 0,
          total_fees_amount: amount(7),
          total_net_amount: amount(193),
          fees_by_gateway: { stripe: amount(5), abacatepay: amount(2), asaas: 0 },
          total_expenses_with_fees: amount(7),
          caixa: amount(193),
          pending_reconciliation_count: pending && !empty ? 1 : 0,
          statement_matched_count: amount(pending ? 1 : 2),
          statement_fees: { stripe: amount(2.67), abacatepay: pending && !empty ? null : 0 },
          total_statement_fees: pending && !empty ? null : amount(2.67),
          cash_after_statement_fees: pending && !empty ? null : amount(190.33),
          expenses_after_statement_fees: pending && !empty ? null : amount(9.67),
        },
        billed_amount_by_offer: empty
          ? []
          : [
              {
                offer_id: 1,
                offer_name: offer.name,
                campaign_name: "Demonstração",
                total_billed_amount: 200,
                paid_orders_count: 2,
                paid_payments_count: 2,
              },
            ],
        asaas_status: [],
      };
    case "/dashboard/billing/gateway-metrics/": {
      const gateway = query.get("gateway");
      const metric = (value: number) => ({
        source: "gateway",
        livemode: false,
        synced_at: date,
        amounts: [{ currency: "BRL", amount: amount(value).toFixed(2) }],
        pending_amounts: [],
      });
      return {
        gateway,
        balance: metric(gateway === "stripe" ? 92.33 : gateway === "abacatepay" ? 98 : 0),
        revenue: metric(gateway === "asaas" ? 0 : 100),
      };
    }
    case "/dashboard/billing/latest-received-payments/":
    case "/dashboard/billing/received-payments/": {
      const search = query.get("search")?.toLowerCase() ?? "";
      const results = payments.filter(
        (p) => !empty && p.user.full_name.toLowerCase().includes(search),
      );
      return {
        results,
        count: results.length,
        total_amount: results.length * 100,
        page: 1,
        total_pages: 1,
        next: null,
        previous: null,
      };
    }
    case "/dashboard/billing/received-payments/1/":
    case "/dashboard/billing/received-payments/2/": {
      const payment = payments[pathname.endsWith("/1/") ? 0 : 1];
      return {
        ...payment,
        order: { id: payment.order, status: "paid", created_at: date, payment_mode: "one_time" },
        student_class: null,
        billing_subscription: null,
        billing_option: null,
        receipt_url: null,
      };
    }
    case "/dashboard/billing/monthly-plan-payments/":
      return {
        period: { month: query.get("month") },
        plans: [],
        totals: {
          total_count: 0,
          paid_count: 0,
          pending_count: 0,
          overdue_count: 0,
          expected_amount: 0,
          received_amount: 0,
          amount_to_receive: 0,
        },
      };
    case "/dashboard/bills/":
      return { count: 0, results: [] };
    case "/dashboard/employee-payments/summary/":
      return { totals: { count: 0, total_amount: "0" }, employee_payments: [] };
    case "/dashboard/employee-payments/employees/simple/":
      return [];
    default:
      throw Error("Consulta indisponível na homologação");
  }
}

export const httpClient = {
  async get<T>(path: string): Promise<T> {
    return fixture(path) as T;
  },
  async post<T = never>(path: string, body: unknown): Promise<T> {
    void path;
    void body;
    throw Error("Homologação somente leitura. Nada foi gravado.");
  },
};
