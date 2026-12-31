import { useState } from "react";
import axios from "axios";
import { connectionOrigin, getServerToken, getServerUrl, isNative, validateServerUrl } from "../api";
import { forgetConnectionToken, readConnectionToken, saveConnectionToken } from "../connection-storage";

export function ServerConnection() {
  const [url, setUrl] = useState(getServerUrl);
  const [token, setToken] = useState(getServerToken);
  const [remember, setRemember] = useState(() => localStorage.getItem("void_remember_connection") !== "false");
  const [showToken, setShowToken] = useState(false);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  function changeUrl(value: string) {
    let oldOrigin = "";
    try { oldOrigin = connectionOrigin(url); } catch {}
    setUrl(value);
    try {
      const nextOrigin = connectionOrigin(value);
      if (nextOrigin !== oldOrigin) setToken(readConnectionToken(nextOrigin, localStorage, sessionStorage));
    } catch { setToken(""); }
    setShowToken(false);
    setMessage("");
  }
  async function copy(value: string, label: string) {
    try { await navigator.clipboard.writeText(value); setMessage(`${label} copied.`); }
    catch { setMessage("Clipboard unavailable. Use Show to select and copy the token, or copy the backend address from its field."); }
  }
  async function connect() {
    setBusy(true);
    setMessage("");
    try {
      const normalized = validateServerUrl(url);
      const origin = connectionOrigin(normalized);
      const cleanedToken = token.trim();
      const response = await axios.get(`${origin}/api/ai/status`, {
        timeout: 90000, headers: cleanedToken ? { Authorization: `Bearer ${cleanedToken}` } : {},
      });
      if (response.data?.app !== "VOID Repo Docs") throw new Error("This address did not return a VOID backend.");
      saveConnectionToken(origin, cleanedToken, remember, localStorage, sessionStorage, normalized);
      setUrl(normalized);
      setToken(cleanedToken);
      setMessage(`Connected. ${remember ? "Saved on this device for next time." : "Token saved for this session only."} Server OpenRouter default: ${response.data.model}. Your Cognitive Engine selection controls the provider used.`);
    } catch (error) {
      setMessage(axios.isAxiosError(error) ? error.response?.data?.error || "Connection failed. Check the server address, network, and access token." : (error as Error).message);
    } finally { setBusy(false); }
  }
  function forget() {
    let origin: string;
    try { origin = connectionOrigin(url); }
    catch { setMessage("Enter a valid backend address first."); return; }
    try { forgetConnectionToken(origin, localStorage, sessionStorage); }
    catch { setMessage("Could not confirm removal of the saved token. Browser/app storage may be unavailable; clear this site's/app's saved data if needed."); return; }
    setToken(""); setShowToken(false);
    setMessage("Forgot this backend's saved access token. Its address is still saved.");
  }
  return <section className="space-y-3 border-y border-brand-border py-4">
    <h3 className="text-sm text-brand-text">Server Connection</h3>
    <p className="text-xs text-brand-muted leading-relaxed">{isNative ? "Connect this device to your VOID backend over HTTPS." : "Leave the URL blank to use this website's backend. It remembers your last saved connection."}</p>
    <label className="block text-xs space-y-1">VOID backend URL
      <input aria-label="VOID backend URL" type="url" disabled={busy} value={url} onChange={e => changeUrl(e.target.value)} placeholder={isNative ? "https://docs.example.com" : "Blank = this website's backend"} className="w-full rounded border border-brand-border bg-black p-2 text-sm" />
    </label>
    <button type="button" onClick={() => { try { void copy(connectionOrigin(url), "Backend URL"); } catch { setMessage("Enter a valid backend address first."); } }} className="text-xs underline text-brand-muted">Copy backend URL</button>
    <label className="block text-xs space-y-1">Server access token (optional)
      <input aria-label="Server access token" disabled={busy} type={showToken ? "text" : "password"} autoComplete="off" maxLength={4096} value={token} onChange={e => setToken(e.target.value)} className="w-full rounded border border-brand-border bg-black p-2 text-sm" />
    </label>
    <div className="flex flex-wrap gap-4 text-xs text-brand-muted">
      <button type="button" onClick={() => setShowToken(value => !value)}>{showToken ? "Hide access token" : "Show access token"}</button>
      <button type="button" disabled={!token} onClick={() => void copy(token, "Access token")} className="disabled:opacity-40">Copy access token</button>
      <button type="button" disabled={busy} onClick={forget}>Forget saved token</button>
    </div>
    <label className="flex items-start gap-2 text-xs text-brand-text">
      <input type="checkbox" disabled={busy} checked={remember} onChange={event => setRemember(event.target.checked)} className="mt-0.5 accent-[#981518]" />
      <span>Remember access token on this device</span>
    </label>
    <p className="text-xs text-brand-muted leading-relaxed">Remembered tokens are stored in this browser/app profile and tied to their backend address. Uncheck on shared devices. Clearing app/browser data removes them; they do not sync between devices.</p>
    <button type="button" disabled={busy} onClick={connect} className="min-h-11 rounded bg-brand-accent px-4 text-sm text-white disabled:opacity-50">{busy ? "Connecting… free hosting may need a minute" : "Save & test connection"}</button>
    <p role="status" className="text-xs leading-relaxed text-brand-text">{message}</p>
  </section>;
}
