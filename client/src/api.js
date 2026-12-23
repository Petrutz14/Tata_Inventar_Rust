/** An error that keeps what is needed to report it. `code` picks the message shown. */
function failure(code, technical, extra) {
  return Object.assign(new Error(code), { code, technical, ...extra });
}

async function send(method, path, body, signal) {
  try {
    return await fetch(`/api${path}`, {
      method,
      signal,
      headers: method === 'GET' ? {} : { 'content-type': 'application/json' },
      body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
    });
  } catch (error) {
    // Without an answer there is no telling whether a change was saved.
    throw failure('no_answer', `${method} /api${path}: ${error.name}: ${error.message}`, { unknown: method !== 'GET' });
  }
}

/** Reads the answer, or throws what went wrong. */
async function answer(method, path, response, read) {
  const what = `${method} /api${path}: HTTP ${response.status}`;
  let data;
  try {
    data = response.ok ? await read(response) : await response.json();
  } catch (error) {
    throw failure('server_error', `${what}, unreadable answer: ${error.message}`, { unknown: method !== 'GET' });
  }
  if (response.ok) return data;
  const code = data?.error ?? 'server_error';
  throw failure(code, [what, code, data?.detail].filter(Boolean).join(' | '), { row: data?.row });
}

export async function api(method, path, body, signal) {
  return answer(method, path, await send(method, path, body, signal), (response) => response.json());
}

/** Saves a file the app makes, such as the CSV export. */
export async function download(path, name) {
  const file = await answer('GET', path, await send('GET', path), (response) => response.blob());
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
