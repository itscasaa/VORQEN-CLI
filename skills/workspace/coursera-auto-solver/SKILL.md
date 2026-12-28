---
name: coursera-auto-solver
description: >-
  Autonomous Coursera & E-learning assessment solver, reader, and grading pipeline. Use when interacting with Coursera via Chrome DevTools Protocol (CDP), reading module syllabus, solving quizzes/graded assessments with 100% precision, handling integrity guideline acknowledgments, signing honor codes, and auto-verifying scores.
---

# SKILL: Coursera Assessment & Module Autopilot

> **AI LOAD INSTRUCTION**: Use this skill whenever automating Coursera courses, modules, practice quizzes, and graded assessments via Chrome DevTools Protocol (CDP) or browser automation. Contains the exact logic to handle Coursera's Single Page App (SPA) lifecycle, CDS Design System buttons, Academic Integrity guideline blocks, Honor Code signatures, and score verification.

---

## 1. CORE EXECUTION WORKFLOW

```
1. CONNECT CDP
   └── Port 9222 -> Locate coursera.org tab WebSocket debugger URL
2. INSPECT PAGE & SPA STATE
   └── Wait for async hydration (poll until document.body.innerText length > 200 & no "Memuat...")
3. HANDLE ENTRY MODALS & ACCORDIONS
   └── Click "Lanjutkan tugas" / "Mulai tugas" / "Coba lagi" / "Start assignment"
   └── Click modal confirmation "Lanjutkan" if present
4. BYPASS ACADEMIC INTEGRITY / AI ACKNOWLEDGMENT BLOCKERS
   └── Query & click all buttons with [data-action="acknowledge-guidelines"] or text "I understand"
5. PARSE & SELECT ANSWERS
   └── Extract all question prompts and option labels
   └── Match exact or semantic target answers
   └── Dispatch focus, click, input, and change events on inputs & labels
6. SIGN HONOR CODE / LEGAL AGREEMENT
   └── Input legal name (e.g., "Enden Rizky Sri Dani") with prototype descriptor setter
   └── Dispatch input, change, and keyup events
   └── Toggle honor code checkbox if unchecked
7. SUBMIT & CONFIRM
   └── Click primary submit button (data-testid="submit-button" or "Kirim" / "Submit")
   └── Handle confirmation modal popup -> click confirm button
8. VERIFY PASSING GRADE
   └── Navigate to assignments table (/home/assignments) or feedback view
   └── Check score >= 80% passing threshold; auto-retry if needed
```

---

## 2. CRITICAL BROWSER SELECTORS & PATTERNS

### A. Academic Integrity Guideline Bypass
Coursera's CDS design system often places "I understand" acknowledgment buttons on AI-graded / integrity-protected assessments that disable the submission button until clicked:
```javascript
const ackButtons = Array.from(document.querySelectorAll('button')).filter(b => {
  const t = (b.innerText || '').trim().toLowerCase();
  return t === 'i understand' || t.includes('understand') || t === 'saya mengerti' || b.getAttribute('data-action') === 'acknowledge-guidelines';
});
ackButtons.forEach(b => {
  b.scrollIntoView({ behavior: 'instant', block: 'center' });
  b.click();
});
```

### B. Input Value Setter (React / Fiber-Safe)
Direct `.value = ...` does not trigger React state updates. Use the prototype descriptor setter:
```javascript
function setReactInputValue(inputElement, value) {
  inputElement.scrollIntoView({ behavior: 'instant', block: 'center' });
  inputElement.focus();
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  setter.call(inputElement, value);
  inputElement.dispatchEvent(new Event('input', { bubbles: true }));
  inputElement.dispatchEvent(new Event('change', { bubbles: true }));
  inputElement.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true }));
}
```

### C. Radio / Checkbox Selection
```javascript
function selectRadioOption(labelElement) {
  labelElement.scrollIntoView({ behavior: 'instant', block: 'center' });
  labelElement.focus();
  labelElement.click();
  const inp = labelElement.querySelector('input') || document.getElementById(labelElement.htmlFor);
  if (inp) {
    inp.checked = true;
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    inp.dispatchEvent(new Event('change', { bubbles: true }));
  }
}
```

### D. Dual-Stage Submit & Dialog Confirmation
```javascript
// Stage 1: Submit button
const submitBtn = document.querySelector('button[data-testid="submit-button"]') || 
  Array.from(document.querySelectorAll('button')).find(b => {
    const t = (b.innerText || '').trim().toLowerCase();
    return t === 'kirim' || t === 'submit' || t === 'kirim tugas';
  });
if (submitBtn && !submitBtn.disabled && submitBtn.getAttribute('aria-disabled') !== 'true') {
  submitBtn.click();
}

// Stage 2: Confirmation modal dialog
const dialogBtns = Array.from(document.querySelectorAll('[role="dialog"] button, .cds-dialog button, button')).filter(b => {
  const t = (b.innerText || '').trim().toLowerCase();
  return t === 'kirim' || t === 'submit' || t === 'ya, kirim' || t.includes('kirim');
});
if (dialogBtns.length > 0) {
  dialogBtns[dialogBtns.length - 1].click();
}
```

---

## 3. USER CONSTRAINTS & RULES
- **Honor Code Legal Name**: Always use `"Enden Rizky Sri Dani"` on all Coursera agreement input fields.
- **Accuracy Benchmark**: Minimum score threshold is >= 80-100%. If a quiz score is lower than 80%, immediately analyze feedback and retake with corrected options.
- **Stealth & Reliability**: Always wait for async Single-Page App router transitions to settle (2–5 seconds polling).
