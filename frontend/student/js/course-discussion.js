(() => {
  const params = new URLSearchParams(location.search);
  const course = params.get('course');
  const question = params.get('question');
  const status = document.querySelector('#threadStatus');
  const body = document.querySelector('#threadQuestion');
  const list = document.querySelector('#threadReplies');
  const form = document.querySelector('#threadReplyForm');
  const more = document.querySelector('#threadMore');
  const answer = document.querySelector('#threadReply');
  const submit = form.querySelector('button');
  const adminView = params.get('from') === 'admin';
  let offset = 0;

  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(course || '') || (question !== null && !/^\d+$/.test(question))) {
    status.textContent = 'This discussion link is incomplete.';
    return;
  }
  const back = document.querySelector('#threadBack');
  const questionsPath = 'courses/' + encodeURIComponent(course) + '/community/questions';
  if (question === null) {
    document.querySelector('#threadHeading').textContent = 'Course questions';
    back.textContent = adminView ? 'Back to admin courses' : 'Back to course questions';
    back.href = adminView ? '../../admin/html/courses.html' :
      'learning.html?' + new URLSearchParams({course, tab: 'questions'});
    more.textContent = 'Load more questions';
    async function loadQuestions() {
      more.disabled = true;
      try {
        const data = await courseApi.request(questionsPath + '?offset=' + offset, {signedIn: true});
        for (const item of data.questions) {
          const row = document.createElement('li');
          const link = document.createElement('a');
          row.className = 'lesson-community-entry';
          link.textContent = item.question;
          link.href = 'course-discussion.html?' + new URLSearchParams({course, question: item.id, from: adminView ? 'admin' : ''});
          row.append(link);
          list.append(row);
        }
        offset += data.questions.length;
        more.hidden = offset >= data.total;
        status.textContent = data.total ? '' : 'No questions yet.';
      } catch (error) {
        status.textContent = error.message || 'Questions could not be loaded.';
      } finally {
        more.disabled = false;
      }
    }
    more.addEventListener('click', loadQuestions);
    loadQuestions();
    return;
  }
  back.href = adminView ? 'course-discussion.html?' + new URLSearchParams({course, from: 'admin'}) :
    'learning.html?' + new URLSearchParams({course, tab: 'questions'});
  const path = questionsPath + '/' + question;

  function addReply(text, admin, date, id) {
    const row = document.createElement('li');
    row.className = 'lesson-community-entry';
    const heading = document.createElement('h2');
    heading.textContent = admin ? 'Administrator' : 'Student reply';
    row.append(heading);
    if (date) {
      const time = document.createElement('time');
      time.dateTime = date;
      time.textContent = new Date(date).toLocaleDateString();
      row.append(time);
    }
    const message = document.createElement('p');
    message.textContent = text;
    row.append(message);
    if(id&&!adminView)row.append(communityReportButton(course,"answer",id));
    list.append(row);
  }

  async function load(continueThread = false, message = '') {
    more.disabled = true;
    status.textContent = 'Loading discussion…';
    const page = continueThread ? offset : 0;
    try {
      const data = await courseApi.request(path + '?offset=' + page, { signedIn: true });
      document.querySelector('#threadHeading').textContent = data.title || 'Question discussion';
      document.querySelectorAll(".thread-video-time").forEach(node => node.remove());
      body.textContent = data.question;
      if (data.videoSeconds != null) {
        const stamp = document.createElement('small');
        stamp.className = 'thread-video-time';
        stamp.textContent = 'Video time ' + Math.floor(data.videoSeconds / 60) + ':' + String(data.videoSeconds % 60).padStart(2, '0');
        body.after(stamp);
      }
      if(!adminView)body.append(communityReportButton(course,"question",question));
      if (!continueThread) {
        list.replaceChildren();
        if (data.previousAnswer) addReply(data.previousAnswer, true);
      }
      for (const reply of data.replies) addReply(reply.body, reply.fromAdmin, reply.createdAt, reply.id);
      offset = page + data.replies.length;
      more.hidden = !data.hasMore;
      form.hidden = !data.canReply;
      status.textContent = message || (list.childElementCount ? '' : 'No replies yet.');
      if (message) status.focus();
    } catch (error) {
      status.textContent = error.message || 'This discussion could not be loaded.';
    } finally {
      more.disabled = false;
    }
  }

  more.addEventListener('click', () => load(true));
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (submit.disabled) return;
    const text = answer.value.trim();
    if (!text) {
      status.textContent = 'Enter a reply before posting.';
      return;
    }
    submit.disabled = true; submit.setAttribute('aria-busy', 'true');
    status.textContent = 'Posting reply…';
    try {
      await courseApi.request(path + '/replies', { signedIn: true, method: 'POST', body: { answer: text } });
      answer.value = '';
      await load(false, 'Reply posted.');
    } catch (error) {
      status.textContent = error.message || 'Could not post your reply.';
    } finally {
      submit.disabled = false; submit.removeAttribute('aria-busy');
    }
  });
  load();
})();
