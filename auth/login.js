const form = document.querySelector('#auth-form')
const title = document.querySelector('#auth-title')
const intro = document.querySelector('#intro')
const feedback = document.querySelector('#feedback')
const nameField = document.querySelector('#name-field')
const emailField = document.querySelector('#email-field')
const password = document.querySelector('#password')
const submit = document.querySelector('#submit')
const switcher = document.querySelector('#switcher')
const googleSection = document.querySelector('#google-section')
const alternative = document.querySelector('#alternative')
const alternateMode = document.querySelector('#alternate-mode')
const toggle = document.querySelector('#toggle-password')
const params = new URLSearchParams(location.search)
const tokenFromLink = () => new URLSearchParams(location.hash.slice(1)).get('xac-nhan')
let confirmToken = tokenFromLink() || history.state?.confirmationToken || null
let mode
let busy = false

const copy = {
  login: ['Đăng nhập', 'Dùng tài khoản Song Kỳ hoặc Google để vào bàn cờ.'],
  register: ['Tạo tài khoản', 'Song Kỳ sẽ gửi một liên kết xác nhận đến email của bạn.'],
  confirm: ['Xác nhận tài khoản', 'Nhập mật khẩu đã đặt khi đăng ký để xác nhận email.']
}

function showFeedback(message, error = false, focus = false) {
  feedback.textContent = message
  feedback.dataset.error = String(error)
  feedback.hidden = !message
  if (focus) feedback.focus()
}

function showPassword(visible) {
  password.type = visible ? 'text' : 'password'
  toggle.textContent = visible ? 'Ẩn' : 'Hiện'
  toggle.setAttribute('aria-label', visible ? 'Ẩn mật khẩu' : 'Hiện mật khẩu')
  toggle.setAttribute('aria-pressed', String(visible))
}

function setMode(next, focus = false) {
  mode = next
  const registering = mode === 'register'
  const confirming = mode === 'confirm'
  const [heading, description] = copy[mode]
  title.textContent = heading
  intro.textContent = description
  submit.textContent = heading
  switcher.hidden = confirming
  nameField.hidden = !registering
  form.elements.name.disabled = !registering
  form.elements.name.required = registering
  emailField.hidden = confirming
  form.elements.email.disabled = confirming
  form.elements.email.required = !confirming
  googleSection.hidden = confirming
  password.autocomplete = registering ? 'new-password' : 'current-password'
  password.minLength = registering ? 12 : 0
  password.placeholder = registering ? 'Từ 12 ký tự' : 'Nhập mật khẩu'
  password.value = ''
  showPassword(false)
  for (const button of switcher.querySelectorAll('button')) {
    button.setAttribute('aria-pressed', String(button.dataset.mode === mode))
  }
  alternative.firstChild.textContent = confirming ? 'Quay lại ' : registering ? 'Đã có tài khoản? ' : 'Chưa có tài khoản? '
  alternateMode.dataset.mode = mode === 'login' ? 'register' : 'login'
  alternateMode.textContent = mode === 'login' ? 'Đăng ký' : 'Đăng nhập'
  showFeedback('')
  if (focus) title.focus()
}

function changeMode(next) {
  if (busy || next === mode) return
  confirmToken = null
  history.replaceState(null, '', location.pathname + (next === 'register' ? '?dang-ky' : ''))
  setMode(next, true)
}

document.querySelectorAll('[data-mode]').forEach(button => {
  button.addEventListener('click', () => changeMode(button.dataset.mode))
})
toggle.addEventListener('click', () => showPassword(password.type === 'password'))

form.addEventListener('submit', async event => {
  event.preventDefault()
  if (busy) return
  const action = mode
  const data = Object.fromEntries(new FormData(form))
  if (action === 'confirm') data.token = confirmToken
  busy = true
  submit.disabled = true
  submit.textContent = 'Đang xử lý…'
  showFeedback('')
  try {
    const response = await fetch('/api/auth/' + action, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    })
    if (response.status === 204) {
      location.assign('/lobby')
      return
    }
    const { message } = await response.json()
    if (response.ok && action === 'confirm') {
      confirmToken = null
      history.replaceState(null, '', location.pathname)
      setMode('login')
    }
    if (response.ok && action === 'register') {
      password.value = ''
      showPassword(false)
    }
    showFeedback(message, !response.ok, true)
  } catch {
    showFeedback('Không kết nối được với máy chủ. Vui lòng thử lại.', true, true)
  } finally {
    busy = false
    submit.disabled = false
    submit.textContent = copy[mode][0]
  }
})

setMode(confirmToken ? 'confirm' : params.has('dang-ky') ? 'register' : 'login')
if (confirmToken) history.replaceState({ confirmationToken: confirmToken }, '', location.pathname)

window.addEventListener('hashchange', () => {
  const token = tokenFromLink()
  if (!token || busy) return
  confirmToken = token
  history.replaceState({ confirmationToken: token }, '', location.pathname)
  setMode('confirm', true)
})

const googleFeedback = {
  unavailable: 'Đăng nhập Google chưa được cấu hình.',
  failed: 'Chưa đăng nhập được với Google. Vui lòng thử lại.',
  email: 'Hãy đăng ký bằng email hoặc dùng tài khoản Gmail hay Google Workspace.',
  existing: 'Email này đã có tài khoản. Hãy đăng nhập bằng mật khẩu rồi liên kết Google ở trang chơi.',
  link: 'Hãy chọn tài khoản Google có cùng địa chỉ email với tài khoản Song Kỳ.'
}
const googleMessage = googleFeedback[params.get('google')]
if (typeof googleMessage === 'string') {
  showFeedback(googleMessage, true)
  history.replaceState(null, '', location.pathname)
} else if (!confirmToken) {
  fetch('/api/auth/status').then(response => response.json()).then(({ user }) => {
    if (user && !busy && mode === 'login') location.replace('/lobby')
  }).catch(() => {})
}
