import { games } from './rules.mjs'

export async function api(path, data) {
  const options = data === undefined ? {} : {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data)
  }
  let response
  try {
    response = await fetch('/api/game' + path, options)
  } catch {
    throw new Error('Mất kết nối với máy chủ. Vui lòng thử lại.')
  }
  if (response.status === 401) {
    location.assign('/')
    throw new Error('Phiên đăng nhập đã hết hạn.')
  }
  const result = await response.json().catch(() => null)
  if (!result) throw new Error('Máy chủ chưa trả về trạng thái bàn chơi. Vui lòng thử lại.')
  if (!response.ok) throw new Error(result.message || 'Không thực hiện được thao tác.')
  return result
}

export function element(tag, text, className) {
  const node = document.createElement(tag)
  if (text !== undefined) node.textContent = text
  if (className) node.className = className
  return node
}

export function link(text, href) {
  const node = element('a', text)
  node.href = href
  return node
}

export function button(text, callback, className) {
  const node = element('button', text, className)
  node.type = 'button'
  node.addEventListener('click', callback)
  return node
}

export function notice(node, text = '', error = false) {
  node.textContent = text
  node.dataset.error = String(error)
  node.hidden = !text
}

export function poll(callback, milliseconds) {
  let timer
  let running = false
  async function run() {
    if (running) return
    clearTimeout(timer)
    running = true
    try {
      if (!document.hidden) await callback()
    } finally {
      running = false
      timer = setTimeout(run, milliseconds)
    }
  }
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) void run()
  })
  void run()
}

export function wirePresence({ invitations, invitationSection, online, count, feedback, invite }) {
  let lastInvites
  let lastOnline
  poll(async () => {
    try {
      const update = await api('/presence', {})
      const nextInvites = JSON.stringify(update.invites)
      if (lastInvites !== nextInvites) {
        lastInvites = nextInvites
        invitationSection.hidden = !update.invites.length
        invitations.replaceChildren(...update.invites.map(entry => {
          const row = element('div', undefined, 'invitation-row')
          row.append(
            element('span', entry.sender + ' mời bạn chơi ' + games[entry.mode].name + ' · ' + entry.code),
            link('Xem bàn', '/room/' + entry.code),
            button('Bỏ qua', async () => {
              try {
                await api('/rooms/' + entry.code + '/dismiss', {})
                row.remove()
                if (!invitations.children.length) invitationSection.hidden = true
              } catch (error) {
                notice(feedback, error.message, true)
              }
            })
          )
          return row
        }))
      }
      const nextOnline = JSON.stringify(update.online)
      if (lastOnline !== nextOnline) {
        lastOnline = nextOnline
        count.textContent = '(' + update.online.length + ')'
        const players = update.online.map(player => {
          const row = element('div', undefined, 'presence-person')
          row.append(element('span', player.name))
          if (invite && player.canInvite !== false) {
            const send = button('Mời', async () => {
              send.disabled = true
              try {
                await invite(player)
              } catch (error) {
                notice(feedback, error.message, true)
              } finally {
                send.disabled = false
              }
            })
            row.append(send)
          }
          return row
        })
        online.replaceChildren(...(players.length ? players : [element('p', 'Chưa có người chơi khác online.')]))
      }
    } catch {
      online.setAttribute('aria-busy', 'false')
      if (lastOnline === undefined) online.textContent = 'Chưa tải được người online. Đang thử lại…'
    }
  }, 12000)
}
