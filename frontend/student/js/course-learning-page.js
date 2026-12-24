PortalNavigation.mount(document);
PortalNavigation.connectStudent();
document.addEventListener('DOMContentLoaded', async () => {
  const root = document.querySelector('#view');
  const params = new URLSearchParams(location.search);
  const id = params.get('course') || 'python-for-beginners';
  try {
    if (params.get('adminPreview') === '1') {
      const record = await courseApi.request('admin/courses/' + encodeURIComponent(id), {signedIn: true});
      const version = normalizeCourseInformation(record.draft);
      document.title = version.title + ' · Classroom preview | AOTMS';
      mountCourseLearning(root, id, version, {
        studentPreview: true,
        trackProgress: false,
        canAccess: () => true
      });
      const notice = courseNode('p', 'Administrator classroom preview · Saved draft · Practice progress is not recorded.');
      notice.setAttribute('role', 'status');
      root.prepend(notice);
      return;
    }
    // Start the authenticated course request alongside the portal role check.
    // Rendering still waits for the role check, including administrator redirects.
    const courseRequest = (async () => {
      const client = await window.studentAuthClient;
      const session = client && (await client.auth.getSession()).data.session;
      if (!session) throw Object.assign(new Error('Log in to continue.'), {status: 401});
      const response = await fetch('/api/v1/courses/' + encodeURIComponent(id) + '/learning', {
        headers: {Authorization: 'Bearer ' + session.access_token},
        signal: AbortSignal.timeout(15000)
      });
      if (!response.ok) throw Object.assign(new Error('Could not load the course.'), {status: response.status});
      const course = await response.json();
      window.settleClassroomSession?.({ user: course.viewer });
      return course;
    })();
    const [course, context] = await Promise.all([courseRequest, window.studentPortalContext]);
    if (context?.redirecting) return;
    window.settleClassroomSession?.({ user: course.viewer });
    const version = normalizeCourseInformation(course);
    document.title = version.title + ' | AOTMS';
    const preview = params.get('preview') === '1';
    const studyTimer = !preview && course.enrolled && typeof createStudySessionTimer === 'function'
      ? createStudySessionTimer(id, params) : null;
    mountCourseLearning(root, id, version, {
      onLesson: studyTimer ? (lesson, center) => studyTimer.attach(lesson, center) : undefined,
      overviewMetadata: { publishedAt: course.publishedAt, loadStats: () => courseApi.publicCourses('courses/' + encodeURIComponent(id)) },
      userId: course.viewer?.id || '',
      videoSessionReady: course.videoSessionReady,
      trackProgress: !preview && course.enrolled,
      certificateRequirements: course.certificateRequirements,
      courseCompletionRequirements: course.courseCompletionRequirements,
      community: createCourseCommunity(id, course.enrolled, course.curriculum, course.support),
      notes: (host, lessonId, key, videoControl, context) => showVideoNotes(
        host, 'me/courses/' + encodeURIComponent(id) + '/video-notes', lessonId, videoControl, context
      ),
      judge: lessonId => 'courses/' + encodeURIComponent(id) + '/lessons/' + encodeURIComponent(lessonId) + '/judge',
      cloudProgress: course.progress,
      saveCloudProgress: (lessonId, done) => courseApi.request(
        'me/courses/' + encodeURIComponent(id) + '/progress',
        { method: 'PUT', body: { lessonId, done }, signedIn: true }
      ),
      canAccess: lesson => (course.enrolled && !preview) || lesson.sample,
      exam: (lessonId, method, body) => courseApi.request(
        'courses/' + encodeURIComponent(id) + '/lessons/' + encodeURIComponent(lessonId) + '/exam',
        { method, body, signedIn: true }
      ),
      practice: (lessonId, answers) => courseApi.request(
        'courses/' + encodeURIComponent(id) + '/lessons/' + encodeURIComponent(lessonId) + '/practice',
        { method: 'POST', body: { answers, publishedAt: course.publishedAt }, signedIn: true }
      ),
      lockReason: 'Enroll in this course to unlock this lesson.'
    });
    if (course.enrolled && !preview) {
      courseApi.importBrowserProgress(course).then(() => {
        root.courseLearning?.mergeImportedProgress(course.progress?.lessons);
      });
    }
  } catch (error) {
    window.settleClassroomSession?.({ status: error.status || 503 });
    console.error('Course player could not open:', error.message);
    root.append(courseNode('h1', error.status === 404 ? 'Course unavailable' : 'Could not load the course'),
      Object.assign(courseNode('a', 'Browse courses'), { href: 'courses.html' }));
  }
});

