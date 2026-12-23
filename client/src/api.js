export async function api(method, path, body) {
  let response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers: method === 'GET' ? {} : { 'content-type': 'application/json' },
      body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
    });
  } catch {
    throw new Error('server_error');
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.error ?? 'server_error');
  return data;
}
