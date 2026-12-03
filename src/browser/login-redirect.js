// Did the site bounce us to its login page instead of the page we asked for?
const LOGIN_PATH = /(^|[/_-])(sign[-_]?in|log[-_]?in|auth|sso|oauth2?)([/_.-]|$)/i;

export function redirectedToLogin(requested, finalUrl) {
  try {
    return LOGIN_PATH.test(new URL(finalUrl).pathname) && !LOGIN_PATH.test(new URL(requested).pathname);
  } catch {
    return false;
  }
}

export class LoginRequiredError extends Error {}

export function loginRequired(url, what = 'its login page') {
  return new LoginRequiredError(
    `${new URL(url).hostname.replace(/^www\./, '')} sent us to ${what}. ` +
    'Sign in under "Pages behind a login" first, then try again.'
  );
}
