(() => {
  const root = document.querySelector('#paymentsRoot');
  const admin = root.dataset.paymentView === 'admin';
  if (!admin) {
    PortalNavigation.mount(document);
    PortalNavigation.connectStudent();
    document.dispatchEvent(new Event('student:portal-mounted'));
  }
  const form = document.querySelector('#paymentFilters');
  const endpoint = admin ? 'admin/payments' : 'me/purchases';
  const money = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
  const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  const shortDate = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  const buttonClass = admin ? 'row-action' : 'btn btn-outline btn-sm';
  const labels = { pending: 'Pending', paid: 'Paid', failed: 'Failed', expired: 'Expired', refunded: 'Refunded' };
  const refundLabels = { pending: 'Refund requested · Under review', approved: 'Refund approved', rejected: 'Refund request rejected' };
  const request = (path, options = {}) => courseApi.request(path, { signedIn: true, ...options });
  const valueDate = value => value ? date.format(new Date(value)) : '—';
  const price = order => money.format(order.amount / 100);
  const courseUrl = (id, path = 'course') => path + '.html?course=' + encodeURIComponent(id);
  const purchaseUrl = order => 'checkout.html?order=' + encodeURIComponent(order.id);
  const checkoutUrl = id => 'checkout.html?course=' + encodeURIComponent(id);
  let page = 1;
  let filters = new URLSearchParams();
  let sequence = 0;
  let firstStudentLoad = true;
  let purchaseView = 'all';
  const purchaseFilters = [...document.querySelectorAll('[data-purchase-view]')];
  const compact = matchMedia(admin ? '(max-width: 900px)' : '(max-width: 1050px)');

  function node(tag, content = '', className = '') {
    const element = document.createElement(tag);
    element.textContent = content;
    if (className) element.className = className;
    return element;
  }
  function button(text, action, className = buttonClass) {
    const element = node('button', text, className);
    element.type = 'button';
    element.addEventListener('click', action);
    return element;
  }
  function link(text, href, className = buttonClass) {
    const element = node('a', text, className);
    element.href = href;
    return element;
  }
  const status = node('p', '', 'payment-status');
  status.setAttribute('role', 'status');
  const list = node('div', '', admin ? 'payment-table-scroll' : 'payment-list');
  const pages = node('nav', '', 'payment-pages');
  pages.setAttribute('aria-label', 'Payment pages');
  const previous = button('Previous', () => load(page - 1));
  const next = button('Next', () => load(page + 1));
  const pageLabel = node('span');
  pages.append(previous, pageLabel, next);
  const layout = admin ? node('div', '', 'admin-payment-layout') : root;
  if (admin) root.append(layout);
  const column = node('div', '', admin ? 'admin-payment-column' : 'purchases-column');
  column.append(status, list, pages);
  layout.append(column);

  const dialog = node('dialog', '', admin ? 'admin-order-detail' : 'purchase-detail');
  const refundDialog = node('dialog', '', 'payment-dialog' + (admin ? ' admin-refund-dialog' : ''));
  root.append(refundDialog);
  const heading = node('h2', 'Order details');
  heading.id = 'paymentDetailsHeading';
  dialog.setAttribute('aria-labelledby', heading.id);
  const detail = node('div');
  const closeDetails = button('Close', () => dialog.close());
  for (const filter of purchaseFilters) {
    filter.addEventListener('click', () => {
      purchaseView = filter.dataset.purchaseView;
      document.querySelector('[data-purchase-all-label]').textContent =
        purchaseView === 'all' ? 'All' : 'Clear filters';
      document.querySelector('[data-purchase-count]').hidden = purchaseView !== 'all';
      purchaseFilters.forEach(control => control.setAttribute('aria-pressed', String(control === filter)));
      if (dialog.open) dialog.close();
      load();
    });
  }
  {
    const header = node('div', '', admin ? 'admin-order-heading' : 'purchase-detail-head');
    header.append(heading, closeDetails);
    dialog.append(header, detail);
    compact.addEventListener('change', () => {
      if (!dialog.open) return;
      dialog.close();
      if (compact.matches) dialog.showModal();
      else dialog.show();
    });
  }
  layout.append(dialog);

  async function busy(event, feedback, task) {
    const control = event.currentTarget;
    control.disabled = true; control.setAttribute('aria-busy', 'true');
    feedback.textContent = '';
    try {
      await task();
    } catch (error) {
      feedback.textContent = error.message;
    } finally {
      control.disabled = false; control.removeAttribute('aria-busy');
    }
  }

  function studentActions(order, inDetails = false, receipt = false) {
    const actions = node('div', '', 'payment-actions');
    if (order.access === 'Active') {
      actions.append(link('Continue learning', courseUrl(order.courseId, 'learning'), 'btn btn-primary btn-sm'));
    }
    if (order.status === 'pending') actions.append(link('Check status', purchaseUrl(order), 'btn btn-primary btn-sm'));
    if (order.checkoutAvailable && ['failed', 'expired'].includes(order.status)) {
      actions.append(link('Try again', checkoutUrl(order.courseId), 'btn btn-primary btn-sm'));
    }
    if (order.checkoutAvailable && order.access === 'Expired') {
      actions.append(link('Renew access', checkoutUrl(order.courseId), 'btn btn-primary btn-sm'));
    }
    if (order.paidAt && order.status !== 'refunded' && !receipt) {
      actions.append(button('View receipt', () => showDetails(order, true)));
    }
    if (!inDetails) actions.append(button(order.status === 'refunded' ? 'View details' : 'Order details',
      () => showDetails(order)));
    if (inDetails && order.status === 'refunded' && order.paidAt && !receipt) {
      actions.append(button('View receipt', () => showDetails(order, true)));
    }
    if (receipt) actions.append(button('Order details', () => showDetails(order)));
    if (order.refundAvailable && !order.refundRequest && !receipt) {
      actions.append(button('Request refund', () => refundForm(order, 'request')));
    }
    return actions;
  }

  function showDetails(order, receipt = false) {
    heading.textContent = receipt ? 'Test receipt' : admin ? 'Order ' + displayOrder(order) : order.course;
    const records = node('dl');
    const values = [
      ['Reference', order.id], ['Course', order.course], ['Amount', price(order)],
      ['Payment', labels[order.status]], ['Course access', order.access],
      ['Order created', valueDate(order.createdAt)],
    ];
    if (order.paidAt) values.push(['Payment confirmed', valueDate(order.paidAt)]);
    if (order.closedAt) values.push(['Status updated', valueDate(order.closedAt)]);
    if (order.refundReason) values.push(['Refund reason', order.refundReason]);
    const refundRequest = order.refundRequest;
    const requestFacts = refundRequest ? [
      ['Refund request', refundLabels[refundRequest.status]],
      ['Student reason', refundRequest.reason],
      ['Requested on', valueDate(refundRequest.requestedAt)],
      ...(refundRequest.reviewNote ? [['Admin decision note', refundRequest.reviewNote]] : []),
      ...(refundRequest.reviewedAt ? [['Reviewed on', valueDate(refundRequest.reviewedAt)]] : [])
    ] : [];
    values.push(...requestFacts);
    if (admin) {
      records.className = 'admin-order-facts';
      const student = link(order.student || 'Student profile', 'students.html?student=' + encodeURIComponent(order.studentId), '');
      const course = link(order.course, 'courses.html?search=' + encodeURIComponent(order.course), '');
      for (const [key, value] of [
        ['Student', student], ['Course', course], ['Amount', price(order) + ' INR'],
        ['Order reference', order.id], ['Enrollment', accessText(order.access)],
        ['Refunds', order.status === 'refunded' ? price(order) : 'None'],
        ...(order.refundReason ? [['Refund reason', order.refundReason]] : []),
        ...(order.refundedBy ? [['Refunded by', order.refundedBy]] : []),
        ...requestFacts,
      ]) {
        const field = node('div');
        const definition = node('dd');
        definition.append(value);
        field.append(node('dt', key), definition);
        records.append(field);
      }
      const states = node('div', '', 'admin-order-states');
      states.append(paymentState(order), accessState(order));
      const timeline = node('ol', '', 'admin-order-timeline');
      for (const [name, time] of [
        ['Order created', order.createdAt], ['Test payment confirmed', order.paidAt],
        [paymentText(order.status), order.closedAt],
      ]) {
        if (!time) continue;
        const step = node('li');
        step.append(node('strong', name), node('small', valueDate(time)));
        timeline.append(step);
      }
      detail.replaceChildren(states);
      if (order.access === 'Needs attention') {
        detail.append(node('p', 'Payment is confirmed, but a course enrollment is missing.', 'admin-access-warning'));
      }
      detail.append(records, node('h3', 'Payment timeline'), timeline);
    } else {
      records.className = 'purchase-facts';
      for (const [key, value] of values) {
        if (key === 'Course' && !receipt) continue;
        const field = node('div');
        field.append(node('dt', key), node('dd', value));
        records.append(field);
      }
      detail.replaceChildren(purchaseState(order), records, node('p', 'Test order · No money moved', 'purchase-meta'),
        studentActions(order, true, receipt));
    }
    if (admin) {
      const actions = node('div', '', 'payment-actions');
      const feedback = node('p');
      feedback.setAttribute('role', 'status');
      actions.append(button('Refresh payment status', event => busy(event, feedback, async () => {
        const refreshed = await request('admin/payments/' + order.id);
        showDetails({ ...refreshed, student: order.student });
        load(page);
      })));
      if (order.refundAvailable && refundRequest?.status === 'pending') {
        actions.append(button('Approve refund', () => refundForm(order, 'approve')),
          button('Reject request', () => refundForm(order, 'reject')));
      } else if (order.refundAvailable) actions.append(button('Issue test refund', () => refundForm(order, 'direct')));
      detail.append(actions, feedback);
    }
    if (!dialog.open) {
      if (compact.matches) dialog.showModal();
      else dialog.show();
    }
  }

  function refundForm(order, action) {
    const config = {
      request: ['Request refund', 'Why are you requesting a refund?', 'Send request',
        'An admin will review your request. Your access stays active until a refund is approved.',
        'me/purchases/' + order.id + '/refund-request'],
      reject: ['Reject refund request', 'Reason for rejection', 'Reject request',
        'The student will see your reason in My Purchases. Their course access is unchanged.',
        'admin/payments/' + order.id + '/reject-refund-request'],
      approve: ['Approve refund', 'Note to the student', 'Approve test refund', null,
        'admin/payments/' + order.id + '/refund?approve_request=true'],
      direct: ['Issue refund', 'Refund reason', 'Confirm test refund', null,
        'admin/payments/' + order.id + '/refund']
    }[action];
    const [headingText, reasonLabel, submitText, help, path] = config;
    const title = node('h2', headingText + ' · ' + order.course);
    title.id = 'paymentRefundTitle';
    refundDialog.setAttribute('aria-labelledby', title.id);
    const refund = node('form', '', 'payment-refund');
    const reason = node('textarea');
    reason.required = true;
    reason.maxLength = 300;
    const label = node('label', reasonLabel);
    label.append(reason);
    const feedback = node('p');
    feedback.setAttribute('role', 'status');
    const confirm = node('button', submitText, 'btn btn-primary btn-sm');
    confirm.type = 'submit';
    const controls = node('div', '', 'payment-actions');
    controls.append(button('Cancel', () => refundDialog.close()), confirm);
    refund.append(
      node('p', help || 'Refund ' + price(order) + ' in test mode. Access granted by this order ends. Progress and issued certificates are retained.'),
      label, controls, feedback,
    );
    refund.addEventListener('submit', event => {
      event.preventDefault();
      busy({ currentTarget: confirm }, feedback, async () => {
        const result = await request(path,
          { method: 'POST', body: { reason: reason.value.trim() } });
        refundDialog.close();
        showDetails({ ...result, student: order.student });
        load(page);
      });
    });
    refundDialog.replaceChildren(title, refund);
    refundDialog.showModal();
    reason.focus();
  }

  function stateOf(order) {
    if (order.status === 'refunded') return ['refund', 'Refunded · Access ended', 'This test purchase was refunded.'];
    if (order.access === 'Active') return ['active', 'Paid · Access active', 'You can continue learning.'];
    if (order.status === 'pending') return ['pending', 'Payment pending', 'You can leave and return to check the status.'];
    if (order.status === 'paid' && order.access === 'Expired') {
      return ['warning', 'Paid · Access expired', 'Renew access if the course is still available.'];
    }
    if (order.status === 'paid') return ['pending', 'Paid · Access pending', 'Check back for an access update.'];
    return ['warning', order.status === 'expired' ? 'Checkout expired' : 'Payment failed', 'No money was charged.'];
  }

  function purchaseState(order) {
    const [tone, title, description] = stateOf(order);
    const state = node('div', '', 'purchase-state purchase-' + tone);
    state.append(node('strong', title), node('p', description));
    return state;
  }

  function renderCards(orders) {
    const history = orders.filter(order => order.access === 'Active' || order.status === 'refunded');
    const historyIds = new Set(history.map(order => order.id));
    const attention = orders.filter(order => !historyIds.has(order.id));
    return [['Needs your attention', attention], ['History', history]].filter(([, items]) => items.length)
      .map(([title, items]) => {
        const isHistory = title === 'History';
        const group = node('section', '', 'purchase-group');
        const label = node('h3', title);
        label.append(node('span', String(items.length), 'purchase-count'));
        const cards = node('div', '', isHistory ? 'purchase-history' : 'purchase-attention');
        for (const order of items) {
          const card = node('article', '', isHistory ? 'purchase-history-row' : 'purchase-card');
          const summary = node('div', '', 'purchase-summary');
          const initials = node('span', order.course.trim().split(/\s+/).slice(0, 2)
            .map(word => word[0]).join('').toUpperCase(), 'purchase-initials');
          initials.setAttribute('aria-hidden', 'true');
          const copy = node('div', '', 'purchase-copy');
          copy.append(node('h4', order.course), node('p', 'Order ' + order.id.slice(0, 8).toUpperCase() +
            ' · ' + shortDate.format(new Date(order.createdAt)), 'purchase-meta'));
          summary.append(initials, copy);
          card.append(summary);
          if (isHistory) {
            const [tone, state] = stateOf(order);
            const refundedOn = order.status === 'refunded' && order.closedAt
              ? ' on ' + shortDate.format(new Date(order.closedAt)) : '';
            card.append(node('strong', state + ' · ' + price(order) + refundedOn, 'purchase-inline purchase-' + tone));
          } else {
            summary.append(node('strong', price(order), 'purchase-amount'));
            card.append(purchaseState(order));
          }
          card.append(studentActions(order));
          if (order.refundRequest) card.append(node('p', refundLabels[order.refundRequest.status], 'purchase-meta'));
          cards.append(card);
        }
        group.append(label, cards);
        return group;
      });
  }

  const displayOrder = order => order.id.slice(0, 8).toUpperCase();
  const paymentText = state => ({ pending: 'Payment pending', failed: 'Payment failed', expired: 'Checkout expired' })[state] || labels[state];
  const accessText = state => ({ Active: 'Access active', Ended: 'Access ended', Expired: 'Access expired',
    'Needs attention': 'Access needs attention', 'Not granted': 'No access' })[state] || state;
  const paymentState = order => node('span', paymentText(order.status), 'admin-payment-state is-' + order.status);
  const accessState = order => node('span', accessText(order.access),
    'admin-payment-state is-' + ({ Active: 'paid', 'Needs attention': 'failed', Expired: 'pending' }[order.access] || 'neutral'));

  function renderTable(orders) {
    const columns = ['Order', 'Student · Course', 'Amount', 'Payment status', 'Course access'];
    const table = node('table');
    const header = table.createTHead().insertRow();
    for (const column of columns) {
      const cell = node('th', column);
      cell.scope = 'col';
      header.append(cell);
    }
    const body = table.createTBody();
    for (const order of orders) {
      const row = body.insertRow();
      if (order.access === 'Needs attention') row.className = 'admin-order-attention';
      const reference = button(displayOrder(order), () => showDetails(order), 'payment-order');
      reference.setAttribute('aria-label', 'Order ' + order.id);
      row.insertCell().append(reference, node('small', shortDate.format(new Date(order.createdAt))));
      row.insertCell().append(node('strong', order.student || 'Student'), node('small', order.course));
      row.insertCell().append(node('strong', price(order)));
      const payment = row.insertCell();
      payment.append(paymentState(order));
      if (order.refundRequest) payment.append(node('small', refundLabels[order.refundRequest.status]));
      row.insertCell().append(accessState(order));
    }
    return [table];
  }

  async function load(target = 1) {
    const current = ++sequence;
    previous.disabled = next.disabled = true;
    list.replaceChildren();
    pageLabel.textContent = '';
    status.textContent = 'Loading orders…';
    const query = new URLSearchParams(filters);
    query.set('page', target);
    if (!admin) query.set('view', purchaseView);
    try {
      const result = await request(endpoint + '?' + query);
      if (current !== sequence) return;
      if (!admin && result.summary) {
        const { summary } = result;
        document.querySelector('#purchaseTotalPaid').textContent = money.format(summary.totalPaid / 100);
        document.querySelector('#purchaseActiveCourses').textContent = summary.activeCourses;
        document.querySelector('#purchaseNeedsAttention').textContent = summary.attention;
        document.querySelector('.purchases-stat-attention').dataset.hasAttention = String(summary.attention > 0);
        purchaseFilters.forEach(control => {
          (control.querySelector('[data-purchase-count]') || control.querySelector('span')).textContent =
            summary[control.dataset.purchaseView];
        });
      }
      if (admin && result.summary) {
        for (const field of document.querySelectorAll('[data-admin-payment-stat]')) {
          const key = field.dataset.adminPaymentStat;
          field.textContent = key === 'collected' ? money.format(result.summary[key] / 100) : result.summary[key];
        }
      }
      page = target;
      pageLabel.textContent = result.items.length || page > 1 ? 'Page ' + page : '';
      if (admin && Number.isInteger(result.total)) {
        pageLabel.textContent = 'Page ' + page + ' of ' + Math.max(1, Math.ceil(result.total / 15))
          + ' · ' + result.total + (result.total === 1 ? ' order' : ' orders');
      }
      previous.disabled = page <= 1;
      next.disabled = !result.hasNext;
      if (!admin) pages.hidden = page === 1 && !result.hasNext;
      status.textContent = result.items.length
        ? 'Showing ' + ((page - 1) * 15 + 1) + '–' + ((page - 1) * 15 + result.items.length) + ' orders'
        : filters.size || purchaseView !== 'all' ? 'No orders match these filters.' : 'No orders yet.';
      if (result.items.length) list.replaceChildren(...(admin ? renderTable(result.items) : renderCards(result.items)));
      if (!admin && firstStudentLoad) {
        firstStudentLoad = false;
        if (result.items.length && !compact.matches && !location.search && !dialog.open) showDetails(result.items[0]);
      }
    } catch (error) {
      if (current !== sequence) return;
      status.textContent = error.message;
      list.append(button('Retry', () => load(target)));
    }
  }

  if (form) {
    const filterAction = document.querySelector('#paymentFilterAction');
    function updateFilterAction() {
      filterAction.textContent = filters.size ? 'Clear filters' : 'Apply filters';
      filterAction.classList.toggle('btn-primary', !filters.size);
      filterAction.classList.toggle('btn-outline', Boolean(filters.size));
    }
    form.addEventListener('submit', event => {
      event.preventDefault();
      if (filters.size) {
        form.reset();
        return;
      }
      const fields = new FormData(form);
      if (fields.get('start') && fields.get('end') && fields.get('start') > fields.get('end')) {
        status.textContent = 'The through date must be on or after the start date.';
        return;
      }
      filters = new URLSearchParams([...fields].filter(([, value]) => value.trim()));
      updateFilterAction();
      load();
    });
    form.addEventListener('reset', () => {
      filters = new URLSearchParams();
      updateFilterAction();
      load();
    });
    request('admin/payments/courses').then(courses => {
      form.elements.course.append(...courses.map(course => new Option(course.name, course.id)));
    }).catch(() => {
      form.elements.course.disabled = true;
      form.append(node('p', 'Course filters could not be loaded. Refresh to retry.'));
    });
  } else {
    const params = new URLSearchParams(location.search);
    const order = params.get('order');
    const course = params.get('course');
    if (course) location.replace(checkoutUrl(course));
    else if (order) {
      request('me/purchases/' + encodeURIComponent(order))
        .then(record => showDetails(record))
        .catch(error => { status.textContent = error.message; });
    }
  }
  load();
})();
