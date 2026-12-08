const accountLink = document.querySelector('#account-link')
const identity = document.querySelector('#player-name')
const linkGoogle = document.querySelector('#link-google')
const logout = document.querySelector('#logout')
const accountFeedback = document.querySelector('#account-feedback')
const googleResult = new URLSearchParams(location.search).get('google')

if (googleResult === 'linked') {
  accountFeedback.textContent = 'Đã liên kết tài khoản Google.'
  history.replaceState(null, '', location.pathname)
}
if (googleResult === 'link-failed') {
  accountFeedback.textContent = 'Chưa liên kết được Google. Hãy chọn tài khoản Google có cùng email và thử lại.'
  history.replaceState(null, '', location.pathname)
}

fetch('/api/auth/status').then(response => response.json()).then(({ user, google }) => {
  if (!user) return
  identity.textContent = user.name
  identity.title = user.email
  identity.hidden = false
  linkGoogle.hidden = !google || user.googleLinked
  logout.hidden = false
  accountLink.hidden = true
  const profile = document.querySelector('#player-profile-link')
  if (profile) profile.hidden = false
}).catch(() => {})

logout.addEventListener('click', async () => {
  logout.disabled = true
  accountFeedback.textContent = ''
  try {
    const response = await fetch('/api/auth/logout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}'
    })
    if (!response.ok) throw new Error('Logout failed')
    location.assign('/')
  } catch {
    accountFeedback.textContent = 'Chưa đăng xuất được. Vui lòng thử lại.'
    logout.disabled = false
  }
})
