import http from 'http';

/**
 * Connect to Chrome DevTools Protocol WebSocket on port 9222
 */
export async function getCourseraWsUrl(port = 9222) {
  return new Promise((resolve, reject) => {
    http.get(`http://127.0.0.1:${port}/json`, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try {
          const tabs = JSON.parse(data);
          const tab = tabs.find(t => t.url && t.url.includes('coursera.org'));
          if (tab) resolve(tab.webSocketDebuggerUrl);
          else reject(new Error('No Coursera tab found on port ' + port));
        } catch (e) {
          reject(e);
        }
      });
    }).on('error', reject);
  });
}

/**
 * Send a CDP JSON-RPC command
 */
export function sendCdpCommand(ws, method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = Math.floor(Math.random() * 1000000);
    const handler = (msg) => {
      try {
        const data = JSON.parse(msg.data);
        if (data.id === id) {
          ws.removeEventListener('message', handler);
          if (data.error) reject(data.error);
          else resolve(data.result);
        }
      } catch (e) {
        // ignore other messages
      }
    };
    ws.addEventListener('message', handler);
    ws.send(JSON.stringify({ id, method, params }));
  });
}

/**
 * Evaluate JavaScript in Coursera browser context
 */
export async function evalCdp(ws, expression) {
  const res = await sendCdpCommand(ws, 'Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: true
  });
  if (res.exceptionDetails) {
    console.error('JS Evaluation error:', res.exceptionDetails);
  }
  return res.result?.value;
}

/**
 * Wait for Coursera SPA router to settle and render content
 */
export async function waitForPageHydration(ws, timeoutSec = 20) {
  const start = Date.now();
  while (Date.now() - start < timeoutSec * 1000) {
    const isLoaded = await evalCdp(ws, `(() => {
      const text = document.body.innerText || '';
      return text.length > 200 && !text.includes('Memuat...');
    })()`);
    if (isLoaded) return true;
    await new Promise(r => setTimeout(r, 1000));
  }
  return false;
}

/**
 * Bypass academic integrity / guidelines buttons ("I understand" / acknowledge-guidelines)
 */
export async function acknowledgeGuidelines(ws) {
  return await evalCdp(ws, `(() => {
    const btns = Array.from(document.querySelectorAll('button')).filter(b => {
      const t = (b.innerText || '').trim().toLowerCase();
      return t === 'i understand' || t.includes('understand') || t === 'saya mengerti' || b.getAttribute('data-action') === 'acknowledge-guidelines';
    });
    btns.forEach(b => {
      b.scrollIntoView({ behavior: 'instant', block: 'center' });
      b.click();
    });
    return { acknowledgedCount: btns.length };
  })()`);
}

/**
 * Select target answers across the quiz form
 */
export async function fillQuizAnswers(ws, targetAnswers, legalName = 'Enden Rizky Sri Dani') {
  return await evalCdp(ws, `(() => {
    const targets = ${JSON.stringify(targetAnswers)};
    const labels = Array.from(document.querySelectorAll('label'));
    const results = [];

    targets.forEach((tText, idx) => {
      let match = labels.find(l => (l.innerText || '').trim() === tText);
      if (!match) {
        match = labels.find(l => (l.innerText || '').trim().toLowerCase().includes(tText.slice(0, 15).toLowerCase()));
      }
      if (match) {
        match.scrollIntoView({ behavior: 'instant', block: 'center' });
        match.focus();
        match.click();
        const inp = match.querySelector('input') || document.getElementById(match.htmlFor);
        if (inp) {
          inp.checked = true;
          inp.dispatchEvent(new Event('input', { bubbles: true }));
          inp.dispatchEvent(new Event('change', { bubbles: true }));
        }
        results.push({ q: idx + 1, target: tText, status: 'clicked' });
      } else {
        results.push({ q: idx + 1, target: tText, status: 'NOT_FOUND' });
      }
    });

    // Signature input
    const textInput = document.querySelector('input[type="text"], input[name="agreement-input"], input[data-testid="honor-code-input"]');
    if (textInput) {
      textInput.scrollIntoView({ behavior: 'instant', block: 'center' });
      textInput.focus();
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
      setter.call(textInput, "${legalName}");
      textInput.dispatchEvent(new Event('input', { bubbles: true }));
      textInput.dispatchEvent(new Event('change', { bubbles: true }));
      textInput.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true }));
    }

    // Checkbox agreement
    const chk = document.querySelector('input[type="checkbox"]');
    if (chk && !chk.checked) {
      chk.click();
      chk.checked = true;
      chk.dispatchEvent(new Event('change', { bubbles: true }));
    }

    return { results, signed: !!textInput, checked: !!chk };
  })()`);
}

/**
 * Two-stage submit (primary button + confirmation dialog)
 */
export async function submitAssessment(ws) {
  // 1. Primary submit button
  const clickRes = await evalCdp(ws, `(() => {
    window.scrollTo(0, document.body.scrollHeight);
    const btns = Array.from(document.querySelectorAll('button'));
    const btn = btns.find(b => {
      const t = (b.innerText || '').trim().toLowerCase();
      return t === 'kirim' || t === 'submit' || t === 'kirim tugas' || t.includes('kirim');
    });
    if (btn) {
      btn.scrollIntoView({ behavior: 'instant', block: 'center' });
      btn.click();
      return { clicked: true, text: btn.innerText.trim(), disabled: btn.disabled };
    }
    return { clicked: false, notFound: true };
  })()`);

  await new Promise(r => setTimeout(r, 2500));

  // 2. Confirmation modal dialog
  const confirmRes = await evalCdp(ws, `(() => {
    const dialogBtns = Array.from(document.querySelectorAll('[role="dialog"] button, .cds-dialog button, button')).filter(b => {
      const t = (b.innerText || '').trim().toLowerCase();
      return t === 'kirim' || t === 'submit' || t === 'ya, kirim' || t.includes('kirim');
    });
    if (dialogBtns.length > 0) {
      const target = dialogBtns[dialogBtns.length - 1];
      target.click();
      return { confirmed: true, text: target.innerText.trim() };
    }
    return { confirmed: false };
  })()`);

  return { primary: clickRes, confirmation: confirmRes };
}
