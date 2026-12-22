// Short-lived user-scoped cache for student dashboard sections.
(() => {
  const TTL_MS = 25000;
  const cache = new Map();
  let migrationStarted = false;

  async function userScope() {
    try {
      const session = await courseApi.session();
      return session?.user?.id || 'anon';
    } catch {
      return 'anon';
    }
  }

  function clear() {
    cache.clear();
  }

  async function fetchCached(key, path, options = {}) {
    const scope = await userScope();
    const fullKey = scope + ':' + key;
    const hit = cache.get(fullKey);
    if (!options.force && hit && (Date.now() - hit.ts < TTL_MS || hit.pending)) {
      return hit.promise;
    }
    const readWithRetry = async () => {
      try { return await courseApi.request(path, { signedIn: true }); }
      catch (error) {
        if (error.status && ![502, 503, 504].includes(error.status)) throw error;
        await new Promise(resolve => setTimeout(resolve, 600));
        return courseApi.request(path, { signedIn: true });
      }
    };
    const promise = readWithRetry().then(data => {
      cache.set(fullKey, { ts: Date.now(), promise: Promise.resolve(data), pending: false });
      return data;
    }).catch(error => {
      cache.delete(fullKey);
      throw error;
    });
    cache.set(fullKey, { ts: Date.now(), promise, pending: true });
    return promise;
  }

  function get(options = {}) {
    const promise = fetchCached('courses', 'me/dashboard/courses', options);
    promise.then(data => {
      if (!migrationStarted) {
        migrationStarted = true;
        setTimeout(() => importLegacyProgress(data), 0);
      }
    }).catch(() => {});
    return promise;
  }

  async function importLegacyProgress(data) {
    try {
      const session = await courseApi.session();
      if (!session) return;
      const prefix = 'aotms-learning-v2:' + session.user.id + ':';
      const pending = data.some(course => course.active &&
        localStorage.getItem(prefix + course.id) && !localStorage.getItem(prefix + course.id + ':cloud-imported'));
      if (!pending) return;
      const courses = await courseApi.request('me/courses', { signedIn: true });
      await Promise.all(courses.filter(c => c.active && localStorage.getItem(prefix + c.id))
        .map(c => courseApi.importBrowserProgress(c)));
      clear();
      const updated = await get({ force: true });
      document.dispatchEvent(new CustomEvent('student:dashboard-updated', { detail: updated }));
    } catch { /* Existing cloud progress remains available; retry on a later visit. */ }
  }

  window.addEventListener('storage', event => {
    if (event.key && event.key.includes('auth-token') && !event.newValue) clear();
  });

  window.StudentDashboardData = { get, fetchCached, clear };
})();
