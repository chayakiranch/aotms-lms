(() => {
  const params = new URLSearchParams(location.search);
  let orderId = params.get('order');
  const courseId = params.get('course');
  const status = document.querySelector('#checkoutStatus');
  const actions = document.querySelector('#checkoutActions');
  const back = document.querySelector('#checkoutBack');
  const form = document.querySelector('#checkoutMethodForm');
  const fields = document.querySelector('#checkoutMethods');
  const payment = document.querySelector('#checkoutPayment');
  const proceed = document.querySelector('#checkoutProceed');
  const proceedArea = document.querySelector('#checkoutProceedArea');
  const bank = document.querySelector('#checkoutBank');
  const couponLabel = document.createElement('div');
  couponLabel.className = 'checkout-coupon';
  const couponCaption = document.createElement('label');
  couponCaption.htmlFor = 'checkoutCoupon'; couponCaption.textContent = 'Coupon code (optional)';
  const couponInput = document.createElement('input');
  couponInput.id = 'checkoutCoupon'; couponInput.type = 'text'; couponInput.maxLength = 60; couponInput.placeholder = 'Enter coupon code';
  couponInput.autocomplete = 'off';
  const couponControls = document.createElement('div'); couponControls.className = 'checkout-coupon-controls';
  couponLabel.append(couponCaption, couponControls);
  couponControls.append(couponInput);
  form.insertBefore(couponLabel, form.firstChild);
  couponLabel.hidden = Boolean(orderId);
  const applyCoupon = document.createElement('button');
  applyCoupon.type = 'button'; applyCoupon.className = 'btn btn-outline'; applyCoupon.textContent = 'Apply coupon';
  const couponMessage = document.createElement('small'); couponMessage.setAttribute('role', 'status');
  couponControls.append(applyCoupon); couponLabel.append(couponMessage);
  let appliedCoupon = null;
  let originalAmount = 0;
  couponInput.addEventListener('input', () => { appliedCoupon = null; couponMessage.textContent = ''; document.querySelector('#checkoutTotal').textContent = format.format(originalAmount); });
  applyCoupon.addEventListener('click', async () => {
    applyCoupon.disabled = true; applyCoupon.setAttribute('aria-busy', 'true');
    try {
      const entered = couponInput.value.trim();
      const quote = await request(coursePath(courseId) + '/coupon-quote', { method:'POST', body:{coupon: entered || null} });
      if (couponInput.value.trim() !== entered) return;
      appliedCoupon = quote.code;
      couponMessage.textContent = quote.discount ? 'Discount: ' + format.format(quote.discount / 100) : 'No coupon applied';
      document.querySelector('#checkoutTotal').textContent = format.format(quote.total / 100);
    } catch(error) { appliedCoupon = null; couponMessage.textContent = error.message; }
    finally { applyCoupon.disabled = false; applyCoupon.removeAttribute('aria-busy'); }
  });
  let ready = false;
  let submitting = false;
  const format = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
  const coursePath = id => 'courses/' + encodeURIComponent(id);
  const orderPath = id => 'me/purchases/' + encodeURIComponent(id);
  const checkoutUrl = id => 'checkout.html?course=' + encodeURIComponent(id);
  const request = (path, options = {}) => courseApi.request(path, { signedIn: true, ...options });

  function message(text, error = false) {
    status.textContent = text;
    status.classList.toggle('checkout-status-error', error);
  }
  function link(label, href) {
    const element = document.createElement('a');
    element.className = 'btn btn-primary';
    element.textContent = label;
    element.href = href;
    actions.append(element);
  }
  function button(label, task, primary = false) {
    const element = document.createElement('button');
    element.type = 'button';
    element.className = primary ? 'btn btn-primary' : 'btn btn-outline';
    element.textContent = label;
    element.addEventListener('click', async () => {
      const buttons = [...actions.querySelectorAll('button')];
      buttons.forEach(control => { control.disabled = true; });
      element.setAttribute('aria-busy', 'true');
      try {
        await task();
      } catch (error) {
        message(error.message, true);
      } finally {
        element.removeAttribute('aria-busy');
        buttons.forEach(control => { control.disabled = false; });
      }
    });
    actions.append(element);
  }
  function setCourse(id, title, amount) {
    originalAmount = amount;
    back.href = 'course.html?course=' + encodeURIComponent(id);
    back.textContent = 'Back to course';
    document.querySelector('#checkoutTitle').textContent = title;
    document.querySelector('#checkoutPrice').textContent = format.format(amount);
    document.querySelector('#checkoutTotal').textContent = format.format(amount);
    document.querySelector('#checkoutCourse').hidden = false;
    document.querySelector('#checkoutTotals').hidden = false;
  }

  function selectedMethod() {
    return form.elements.method.value;
  }

  function updateMethod() {
    const method = selectedMethod();
    for (const option of form.querySelectorAll('.checkout-option-details')) {
      option.hidden = option.id !== 'checkout-' + method;
    }
    bank.disabled = method !== 'bank';
    const needsBank = method === 'bank' && !bank.value;
    proceed.disabled = !ready || submitting || !method || needsBank;
    if (ready && !submitting) {
      message(!method ? 'Select a payment method to unlock Proceed.'
        : needsBank ? 'Select a bank to continue.' : '');
    }
  }

  function setReady(value) {
    ready = value;
    fields.disabled = !value;
    updateMethod();
  }

  form.addEventListener('change', updateMethod);
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (proceed.disabled) return;
    if (!orderId && couponInput.value.trim() && !appliedCoupon) { message('Apply the coupon to review the discount before proceeding.',true); return; }
    submitting = true;
    fields.disabled = true;
    updateMethod();
    message('');
    proceed.setAttribute('aria-busy', 'true');
    try {
      if (!orderId) {
        const order = await request(coursePath(courseId) + '/checkout', { method: 'POST', body: { coupon: appliedCoupon } });
        orderId = order.id;
        couponLabel.hidden = true;
        history.replaceState(history.state, '', 'checkout.html?order=' + encodeURIComponent(orderId));
      }
      const order = await request(orderPath(orderId) + '/simulate', {
        method: 'POST', body: { outcome: 'paid' },
      });
      submitting = false;
      renderOrder(order);
    } catch (error) {
      submitting = false;
      setReady(true);
      message(error.message, true);
    } finally { proceed.removeAttribute('aria-busy'); }
  });

  function renderOrder(order) {
    setCourse(order.courseId, order.course, order.amount / 100);
    document.querySelector('#checkoutAccess').textContent = order.access === 'Not granted'
      ? 'Course access begins after a successful test payment.' : 'Course access: ' + order.access;
    actions.replaceChildren();
    const pending = order.status === 'pending' && order.checkoutAvailable;
    payment.hidden = proceedArea.hidden = !pending;
    setReady(pending);
    if (pending) return;
    if (order.status === 'pending') {
      message('This test order is pending, but checkout is no longer available.');
    } else if (order.access === 'Active') {
      message('Test payment successful. Your course is ready.');
      link('Start learning', 'learning.html?course=' + encodeURIComponent(order.courseId));
    } else if (order.status === 'refunded') {
      message('This test order was refunded. Access from this order has ended.');
    } else if (['failed', 'expired'].includes(order.status) || order.access === 'Expired') {
      message(order.status === 'failed' ? 'The simulated payment failed.'
        : order.status === 'expired' ? 'This test checkout was cancelled.' : 'Course access has expired.');
      if (order.checkoutAvailable) link(order.access === 'Expired' ? 'Renew access' : 'Try again', checkoutUrl(order.courseId));
    }
  }

  async function load() {
    actions.replaceChildren();
    message('Loading checkout…');
    try {
      if (orderId) {
        renderOrder(await request(orderPath(orderId)));
        return;
      }
      if (!courseId) {
        message('Choose a course to start checkout.');
        link('Browse courses', 'courses.html');
        return;
      }
      const [config, course, session] = await Promise.all([
        courseApi.request(coursePath(courseId) + '/checkout'),
        courseApi.publicCourses(coursePath(courseId)),
        courseApi.session(),
      ]);
      if (!config.testMode || course.access !== 'paid' || course.enrollment !== 'open') {
        message('Test checkout is unavailable for this course.');
        link('Back to course', 'course.html?course=' + encodeURIComponent(courseId));
        return;
      }
      setCourse(courseId, course.title, course.price);
      document.querySelector('#checkoutAccess').textContent = course.accessDays
        ? course.accessDays + ' days of access' : 'Lifetime access';
      if (!session) {
        message('Sign in to continue with test checkout.');
        link('Sign in to continue', 'login.html?next=checkout&course=' + encodeURIComponent(courseId));
        return;
      }
      setReady(true);
    } catch (error) {
      message(error.message, true);
      button('Retry', load);
    }
  }

  load();
})();
