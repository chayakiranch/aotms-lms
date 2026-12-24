/* [NEW] Frontend enrollment adapter. Replace with authenticated server entitlements for production. */
const courseAccess = {
  user() { return sessionStorage.getItem('aotmsStudentId') || sessionStorage.getItem('aotmsStudentEmail') || sessionStorage.getItem('aotmsStudentName') || 'guest'; },
  // [NEW] Preserve the existing student progress key so earlier completions carry forward.
  progressKey(id) { return 'aotms-learning-v2:' + this.user() + ':' + id; },
  progress(id) {
    try { return JSON.parse(localStorage.getItem(this.progressKey(id))) || {}; }
    catch { return {}; }
  },
  // [NEW] Store a student-facing history without copying questions or answer keys.
  results() {
    try {
      const rows = JSON.parse(localStorage.getItem('aotms-results:' + this.user()));
      return Array.isArray(rows) ? rows : [];
    } catch { return []; }
  },
  recordResult(result) {
    const rows = this.results().filter(row => row.id !== result.id);
    localStorage.setItem('aotms-results:' + this.user(), JSON.stringify([result, ...rows].slice(0, 200)));
  },
  key(id) { return 'aotms-enrollment:' + this.user() + ':' + id; },
  enrollment(id) { try { return JSON.parse(localStorage.getItem(this.key(id))); } catch { return null; } },
  enroll(id,course) {
    const now=Date.now();
    const entry={enrolledAt:now,expiresAt:course.accessPeriod==='limited'?now+Number(course.accessDays)*86400000:null};
    localStorage.setItem(this.key(id),JSON.stringify(entry));return entry;
  },
  allows(id,course) {
    const entry=this.enrollment(id);
    if(entry)return !entry.expiresAt||entry.expiresAt>Date.now();
    return this.user()!=='guest' && typeof demoEnrolledCourseIds!=='undefined' && demoEnrolledCourseIds.has(id) && course.accessPeriod!=='limited';
  }
};
