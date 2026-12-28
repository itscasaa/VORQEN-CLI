# Coursera Automation & Assessment Cheat Sheet

## 1. URL Navigation Patterns
- Course Module Home: `https://www.coursera.org/learn/<course-slug>/home/module/<module-num>`
- Assignments Table: `https://www.coursera.org/learn/<course-slug>/home/assignments`
- Practice Quiz Landing: `https://www.coursera.org/learn/<course-slug>/assignment-submission/<quiz-id>/practice-quiz`
- Practice Quiz Attempt: `https://www.coursera.org/learn/<course-slug>/assignment-submission/<quiz-id>/practice-quiz/attempt`
- Graded Quiz Landing: `https://www.coursera.org/learn/<course-slug>/assignment-submission/<quiz-id>/<quiz-slug>`
- Graded Quiz Attempt: `https://www.coursera.org/learn/<course-slug>/assignment-submission/<quiz-id>/<quiz-slug>/attempt`

---

## 2. Typical Blocker & Troubleshooting Matrix

| Issue | Cause | Fix / Action |
|---|---|---|
| Submit button is disabled (`cds-button-disabled`) | Academic integrity guidelines / AI prompts not acknowledged | Query `button[data-action="acknowledge-guidelines"]` or text `"I understand"` and trigger `.click()` on all instances |
| Input signature does not register in React state | Direct property assignment bypasses React Fiber synthetic events | Use `Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, name)` followed by `input`, `change`, `keyup` events |
| Attempt page shows blank / "Memuat..." | SPA routing hydration delay | Poll `document.body.innerText` until length > 200 and does not contain `Memuat...` |
| Multiple confirmation buttons on dialog | Dialog rendered inside nested portals | Query `[role="dialog"] button` and target the affirmative submission button (`ya, kirim` / `submit`) |
| Quiz score below threshold | Ambiguous wording or distractor option | Fetch feedback from `assignment-submission/<quiz-id>/practice-quiz` or `/home/assignments`, parse incorrect items, correct answer targets, and retake |
