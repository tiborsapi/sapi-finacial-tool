const { Given, When, Then } = require('@cucumber/cucumber');
const { expect } = require('../../support/world');

/** A date relative to today, as `YYYY-MM-DD` in the local time zone the browser also uses. */
function localDate(offsetDays = 0) {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-');
}

function invoiceRow(world, alias) {
  return world.page.getByRole('row').filter({ hasText: world.invoiceNumberFor(alias) });
}

/** Narrows the list to this scenario's invoices, so data from other runs cannot interfere. */
async function showOwnInvoices(world) {
  await world.page.getByLabel('Search invoices').fill(world.invoicePrefix);
}

async function storeInvoice(world, alias, changes) {
  const response = await world.page.request.post(`${world.baseUrl}/api/invoices`, {
    data: {
      invoice_number: world.invoiceNumberFor(alias),
      direction: 'issued',
      partner_name: 'E2E Partner Ltd.',
      amount_cents: 10000,
      issue_date: localDate(-30),
      due_date: localDate(7),
      ...changes,
    },
  });
  expect(response.status(), `Creating invoice ${alias} through the API`).toBe(201);
  world.invoiceIds.set(alias, (await response.json()).id);
}

async function fillNewInvoice(world, alias, amount, partner) {
  await world.page.getByRole('button', { name: /Add invoice/ }).click();
  const dialog = world.page.getByRole('dialog');
  await dialog.getByLabel('Invoice number').fill(world.invoiceNumberFor(alias));
  await dialog.getByLabel('Partner').fill(partner);
  await dialog.getByLabel(/Amount/).fill(amount);
  return dialog;
}

async function saveNewInvoice(world, dialog, alias) {
  const saved = world.page.waitForResponse(
    (response) => response.request().method() === 'POST' && response.url().endsWith('/api/invoices'),
  );
  await dialog.getByRole('button', { name: 'Add invoice' }).click();
  world.saveTraceIds.set(alias, (await saved).headers()['x-trace-id']);
  await expect(dialog).toBeHidden();
  await showOwnInvoices(world);
  await expect(invoiceRow(world, alias)).toBeVisible();
}

Given('the invoices page is open', async function () {
  const response = await this.page.goto(this.baseUrl);
  expect(response.status(), 'The development site should return HTTP 200').toBe(200);
  await this.page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Invoices' }).click();
  await expect(this.page.locator('h1')).toContainText('Invoices');
  const apiResponse = await this.page.request.get(`${this.baseUrl}/api/invoices`);
  expect(apiResponse.status(), 'The same-origin invoice API should return HTTP 200').toBe(200);
});

Given(
  'an open invoice {string} of {int} cents that was due yesterday is stored',
  async function (alias, amountCents) {
    await storeInvoice(this, alias, { amount_cents: amountCents, due_date: localDate(-1) });
  },
);

Given(
  'an open invoice {string} of {int} cents that is due next week is stored',
  async function (alias, amountCents) {
    await storeInvoice(this, alias, { amount_cents: amountCents });
  },
);

Given('an income {string} of {int} cents is stored', async function (alias, amountCents) {
  const response = await this.page.request.post(`${this.baseUrl}/api/incomes`, {
    data: {
      amount_cents: amountCents,
      source: this.sourceFor(alias),
      category: 'Business',
      description: 'E2E invoice settlement',
      received_on: localDate(),
    },
  });
  expect(response.status(), `Creating income ${alias} through the API`).toBe(201);
  this.incomeIds.set(alias, (await response.json()).id);
});

When(
  'I add an issued invoice {string} of {string} for partner {string}',
  async function (alias, amount, partner) {
    const dialog = await fillNewInvoice(this, alias, amount, partner);
    await saveNewInvoice(this, dialog, alias);
  },
);

When(
  'I add an issued invoice {string} linked to the income {string}',
  async function (alias, incomeAlias) {
    // The income was stored after the page loaded; reload so the form offers it.
    await this.page.reload();
    const dialog = await fillNewInvoice(this, alias, '1500.00', 'E2E Partner Ltd.');
    const linkedIncome = dialog.getByLabel(/Linked income/);
    await expect(linkedIncome.locator(`option[value="${this.incomeIds.get(incomeAlias)}"]`)).toHaveCount(1);
    await linkedIncome.selectOption(this.incomeIds.get(incomeAlias));
    await saveNewInvoice(this, dialog, alias);
  },
);

When('I list my invoices', async function () {
  await this.page.reload();
  await showOwnInvoices(this);
});

When('I show only overdue invoices', async function () {
  await this.page.getByLabel('Overdue only').check();
});

When('I mark the invoice {string} as paid', async function (alias) {
  await this.page.getByRole('button', { name: `Mark ${this.invoiceNumberFor(alias)} as paid` }).click();
});

When('I delete the invoice {string}', async function (alias) {
  this.page.once('dialog', (dialog) => dialog.accept());
  await this.page.getByRole('button', { name: `Delete ${this.invoiceNumberFor(alias)}` }).click();
  await expect(invoiceRow(this, alias)).toHaveCount(0);
});

When(
  'I try to add another invoice with the number of {string} in lower case',
  async function (alias) {
    const dialog = await fillNewInvoice(this, alias, '10.00', 'Another Partner');
    await dialog.getByLabel('Invoice number').fill(this.invoiceNumberFor(alias).toLowerCase());
    await dialog.getByRole('button', { name: 'Add invoice' }).click();
  },
);

Then('the invoice {string} is listed with status {string}', async function (alias, status) {
  await expect(invoiceRow(this, alias).locator('.status')).toHaveText(status);
});

Then('only the invoice {string} is listed', async function (alias) {
  await expect(this.page.locator('tbody tr')).toHaveCount(1);
  await expect(invoiceRow(this, alias)).toBeVisible();
});

Then(
  'the summary shows {string} open and {string} overdue',
  async function (openAmount, overdueAmount) {
    await expect(this.page.getByTestId('open-amount')).toHaveText(openAmount);
    await expect(this.page.getByTestId('overdue-amount')).toHaveText(overdueAmount);
  },
);

Then(
  'the invoice {string} is saved in the database as {string} with {int} cents',
  async function (alias, status, amountCents) {
    const invoice = await this.findInvoice(alias);
    expect(invoice, `Expected ${this.invoiceNumberFor(alias)} to be stored`).toBeDefined();
    expect(invoice.status).toBe(status);
    expect(Number(invoice.amount_cents)).toBe(amountCents);
    this.invoiceIds.set(alias, invoice.id);
  },
);

Then('the invoice {string} is saved in the database as paid today', async function (alias) {
  await expect.poll(async () => (await this.findInvoice(alias))?.status).toBe('paid');
  expect((await this.findInvoice(alias)).paid_on).toBe(localDate());
});

Then(
  'the invoice {string} is linked to the income {string} in the database',
  async function (alias, incomeAlias) {
    const invoice = await this.findInvoice(alias);
    expect(invoice?.income_id).toBe(this.incomeIds.get(incomeAlias));
  },
);

Then('the invoice {string} is absent from the database', async function (alias) {
  expect(await this.findInvoice(alias)).toBeUndefined();
});

Then('the invoice number field shows {string}', async function (message) {
  const field = this.page.getByRole('dialog').getByLabel('Invoice number');
  await expect(field).toHaveAttribute('aria-invalid', 'true');
  await expect(field).toHaveAccessibleDescription(message);
});

Then(
  'the backend logs {string} for the invoice {string}',
  async function (eventName, alias) {
    if (!this.dockerAvailable) return;

    const invoiceId = this.invoiceIds.get(alias) ?? (await this.findInvoice(alias))?.id;
    expect(invoiceId, `No database id was captured for ${alias}`).toBeDefined();

    await expect
      .poll(
        async () =>
          (await this.backendLogs())
            .split('\n')
            .some((line) => line.includes(eventName) && line.includes(invoiceId)),
        { message: `Expected a backend log line with ${eventName} for ${invoiceId}`, timeout: 10_000 },
      )
      .toBe(true);
  },
);

/** The span of `trace` named `name`. */
function spanNamed(trace, name) {
  const span = trace.spans.find((candidate) => candidate.operationName === name);
  expect(span, `Span ${name} in ${trace.spans.map((each) => each.operationName)}`).toBeDefined();
  return span;
}

function parentOf(trace, span) {
  const parent = span.references.find((reference) => reference.refType === 'CHILD_OF');
  return trace.spans.find((candidate) => candidate.spanID === parent?.spanID);
}

Then(
  'the save of the invoice {string} is recorded as one trace with these steps:',
  async function (alias, steps) {
    const traceId = this.saveTraceIds.get(alias);
    expect(traceId, 'The save response should carry an x-trace-id header').toMatch(/^[0-9a-f]{32}$/);
    const expected = steps.hashes();

    // The backend exports spans in batches, so the trace shows up after a moment.
    await expect
      .poll(async () => (await this.findTrace(traceId))?.spans.length ?? 0, {
        message: `Expected trace ${traceId} in Jaeger`,
        timeout: 15_000,
      })
      .toBeGreaterThanOrEqual(expected.length);

    const trace = await this.findTrace(traceId);
    for (const { step, inside } of expected) {
      const parent = parentOf(trace, spanNamed(trace, step));
      expect(parent?.operationName ?? '', `The step that ${step} runs inside`).toBe(inside);
    }
    this.trace = trace;
    this.traceRoot = spanNamed(trace, expected[0].step);
  },
);

Then("every step of that trace has a duration within the request's", function () {
  const root = this.traceRoot;
  expect(root.duration, 'Duration of the request').toBeGreaterThan(0);
  // Jaeger rounds times down to microseconds, so an end can move by one.
  const requestEnd = root.startTime + root.duration + 1;
  for (const span of this.trace.spans) {
    expect(span.startTime, `Start of ${span.operationName}`).toBeGreaterThanOrEqual(root.startTime);
    expect(span.startTime + span.duration, `End of ${span.operationName}`).toBeLessThanOrEqual(requestEnd);
  }
});

Then('the backend logs {string} with the id of that trace', async function (eventName) {
  if (!this.dockerAvailable) return;

  const traceId = this.trace.traceID;
  await expect
    .poll(
      async () =>
        (await this.backendLogs())
          .split('\n')
          .some((line) => line.includes(eventName) && line.includes(`trace_id=${traceId}`)),
      { message: `Expected a backend log line with ${eventName} and trace_id=${traceId}`, timeout: 10_000 },
    )
    .toBe(true);
});
