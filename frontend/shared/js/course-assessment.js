/* [NEW] Shared strict parser for pasted banks and uploaded TSV/TXT files. */
function parseCourseQuestionBank(text, existing = 0) {
  const rows=String(text).replace(/^\uFEFF/,'').split(/\r?\n/).filter(line=>line.trim());
  if(rows[0]?.split('\t')[0]?.trim().toLowerCase()==='question')rows.shift();
  if(!rows.length||rows.length+existing>500)throw Error('The bank must contain between 1 and 500 questions.');
  return rows.map((row,index)=>{
    const [text='',a='',b='',c='',d='',answer='',explanation='']=row.split('\t').map(cell=>cell.trim());
    const choices=[a,b,c,d];while(choices.length&&!choices.at(-1))choices.pop();
    const correct=/^[A-D]$/i.test(answer)?'ABCD'.indexOf(answer.toUpperCase()):-1;
    if(!text||choices.length<2||choices.some(choice=>!choice)||correct<0||correct>=choices.length)throw Error('Question row '+(index+1)+' is incomplete or has an invalid correct answer.');
    return {text,choices,correct,explanation};
  });
}

function createCourseAttempt(assessment, previous = [], exam = false) {
  const questions = assessment.questions;
  const count = assessment.count || questions.length;
  if (count < 1 || count > questions.length) throw Error('The question bank is unavailable.');
  if (questions.some((question) => !question.text || question.choices.length < 2 ||
      question.choices.some((choice) => !choice) || question.correct < 0 || question.correct >= question.choices.length)) {
    throw Error('Complete the questions and choose the correct answers before starting.');
  }
  let selection;
  for (let retry = 0; retry < 64; retry++) {
    const indices = questions.map((_, index) => index);
    for (let index = exam ? indices.length - 1 : 0; index > 0; index--) { // [CHANGED] Practice quizzes keep their authored order.
      const swap = Math.floor(Math.random() * (index + 1));
      [indices[index], indices[swap]] = [indices[swap], indices[index]];
    }
    selection = indices.slice(0, count);
    const key = [...selection].sort((a, b) => a - b).join(',');
    if (count === questions.length || !previous.includes(key) || retry === 63) { // [CHANGED] Prefer fresh sets without blocking valid remaining attempts in a small bank.
      return {
        key, exam, pass: assessment.pass,
        deadline: assessment.minutes ? Date.now() + assessment.minutes * 60000 : null,
        questions: selection.map((index) => questions[index])
      };
    }
  }
  throw Error('No unused question set could be selected. Increase the question bank or change the question count.');
}

function courseAttemptView(attempt) {
  return {
    deadline: attempt.deadline,
    questions: attempt.questions.map(({ text, choices }) => ({ text, choices }))
  };
}

function gradeCourseAttempt(attempt, answers) {
  const correct = attempt.questions.reduce((total, question, index) =>
    total + Number(answers[index] === question.correct), 0);
  const percent = Math.round(correct * 100 / attempt.questions.length);
  return {
    correct, total: attempt.questions.length, percent,
    passed: correct * 100 >= attempt.pass * attempt.questions.length,
    feedback: attempt.exam ? [] : attempt.questions.map((question, index) => ({
      correct: answers[index] === question.correct,
      answer: question.choices[question.correct],
      explanation: question.explanation
    }))
  };
}

if (typeof module === 'object' && module.exports) {
  module.exports = { parseCourseQuestionBank, createCourseAttempt, courseAttemptView, gradeCourseAttempt }; // [CHANGED]
}
