// Some privacy settings deny even reading window.sessionStorage.
// Keep control tokens tab-local. Never put them in cookies, URLs or localStorage.
export const tabStore = {
  get(key) {
    try {
      return sessionStorage.getItem(key)
    } catch {
      return null
    }
  },
  set(key, value) {
    try {
      sessionStorage.setItem(key, value)
      return sessionStorage.getItem(key) === value
    } catch {
      return false
    }
  },
  remove(key) {
    try {
      sessionStorage.removeItem(key)
    } catch {
      // Cleanup is best effort when the browser has revoked access.
    }
  },
}
