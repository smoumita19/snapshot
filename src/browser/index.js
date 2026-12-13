// Public surface of the browser layer.
export { withContext, withBundledContext, closeContext } from './context.js';
export { startLogin, finishLogin, stopLogin, sessionStatus, signOutAll } from './login.js';
export { redirectedToLogin, loginRequired, LoginRequiredError } from './login-redirect.js';

import { getContext } from './context.js';
import { writeCookiesTxt } from './cookies.js';

/** Export the signed-in profile's cookies as cookies.txt (for yt-dlp). */
export async function writeCookiesFile(file) {
  return writeCookiesTxt(await getContext(), file);
}
