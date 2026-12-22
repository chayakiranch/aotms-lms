(() => {
  const runtimeUrl = 'https://cdn.jsdelivr.net/pyodide/v0.26.4/full/';
  const outputLimit = 50000;

  function executeInWorker() {
    self.onmessage = async ({data}) => {
      self.onmessage = null;
      const {language, source, input, runtime, limit} = data;
      let used = 0;
      const send = self.postMessage.bind(self);
      const emit = (kind, value) => {
        const text = String(value);
        used += text.length + 1;
        if (used > limit) throw new Error('Output limit reached.');
        send({kind, text});
      };
      try {
        if (language === 'python') {
          importScripts(runtime + 'pyodide.js');
          const python = await loadPyodide({
            indexURL: runtime,
            stdout: text => emit('output', text),
            stderr: text => emit('errorOutput', text),
          });
          const lines = input ? input.replace(/\r\n/g, '\n').split('\n') : [];
          if (input.endsWith('\n')) lines.pop();
          let index = 0;
          python.setStdin({stdin: () => lines[index++] ?? null});
          send({kind: 'running'});
          const result = await python.runPythonAsync(source);
          result?.destroy?.();
        } else {
          for (const method of ['log', 'info', 'warn', 'error']) {
            console[method] = (...values) => emit(method === 'error' ? 'errorOutput' : 'output', values.map(String).join(' '));
          }
          const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
          send({kind: 'running'});
          await new AsyncFunction('input', source)(input);
        }
        send({kind: 'done'});
      } catch (error) {
        send({kind: 'failed', text: String(error?.message || error).slice(0, 4000)});
      }
    };
  }

  function start({language, source, input}, onUpdate) {
    const frame = document.createElement('iframe');
    frame.hidden = true;
    frame.title = 'Isolated browser code runner';
    frame.setAttribute('sandbox', 'allow-scripts');
    const workerCode = '(' + executeInWorker.toString() + ')();';
    const bridge = `
      const workerUrl = URL.createObjectURL(new Blob([${JSON.stringify(workerCode)}], {type: 'text/javascript'}));
      const worker = new Worker(workerUrl);
      URL.revokeObjectURL(workerUrl);
      worker.onmessage = event => parent.postMessage(event.data, '*');
      worker.onerror = event => parent.postMessage({kind: 'failed', text: event.message}, '*');
      addEventListener('message', event => {
        if (event.source === parent) {
          if (event.data?.stop) worker.terminate();
          else worker.postMessage(event.data);
        }
      });
      parent.postMessage({kind: 'ready'}, '*');
    `;
    const policy = language === 'python'
      ? "default-src 'none'; script-src 'unsafe-inline' 'wasm-unsafe-eval' blob: " + runtimeUrl +
        "; connect-src " + runtimeUrl + "; worker-src blob:"
      : "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob:; worker-src blob:";
    frame.srcdoc = '<meta http-equiv="Content-Security-Policy" content="' + policy + '">' +
      '<script>' + bridge.replace(/<\/script/gi, '<\\/script') + '</script>';

    let closed = false;
    let timer;
    function stop() {
      if (closed) return;
      closed = true;
      clearTimeout(timer);
      window.removeEventListener('message', receive);
      frame.contentWindow?.postMessage({stop: true}, '*');
      frame.remove();
    }
    function expire(text) {
      stop();
      onUpdate({kind: 'failed', text});
    }
    function receive(event) {
      if (event.source !== frame.contentWindow || !event.data) return;
      const {kind, text} = event.data;
      if (kind === 'ready') {
        frame.contentWindow.postMessage({language, source, input, runtime: runtimeUrl, limit: outputLimit}, '*');
        return;
      }
      if (kind === 'running') {
        clearTimeout(timer);
        timer = setTimeout(() => expire('Execution stopped after 10 seconds.'), 10000);
      }
      if (kind === 'done' || kind === 'failed') stop();
      onUpdate({kind, text});
    }
    window.addEventListener('message', receive);
    timer = setTimeout(() => expire('The runtime could not start. Check your connection and try again.'), 45000);
    document.body.append(frame);
    return stop;
  }

  window.compilerBrowserRunner = {start};
})();
