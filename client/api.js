let refresh;
export async function api(path, method = "GET", body, retry = true) {
  const response = await fetch("/api" + path, {
    method,
    headers: { "Content-Type": "application/json", "X-FlowPilot": "1" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (response.status === 401 && retry && !path.startsWith("/auth/")) {
    refresh ??= fetch("/api/auth/refresh", {
      method: "POST",
      headers: { "X-FlowPilot": "1" },
    }).finally(() => {
      refresh = null;
    });
    if ((await refresh).ok) return api(path, method, body, false);
    if (path !== "/me") window.dispatchEvent(new Event("expired"));
  }
  if (response.status === 204) return null;
  const data = await response.json();
  if (!response.ok)
    throw Object.assign(Error(data.error || "Request failed."), {
      status: response.status,
    });
  return data;
}
