import { variants as gameVariants } from './variants/catalog.mjs'
import {
  AlignmentType, BorderStyle, Document, HeadingLevel, Packer, Paragraph, Table, TableCell,
  TableLayoutType, TableRow, TextRun, WidthType
} from 'docx'
import { square } from './rules.mjs'

const dateFormat = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Ho_Chi_Minh' })
const variants = { standard: 'Tiêu chuẩn', dark: 'Cờ úp', original: 'Nguyên bản', balanced: 'Cân bằng', 'chinese-area': 'Tính diện tích kiểu Trung Quốc', kujifunza: 'Bao cho người mới' }
const gameNames = { chess: 'Cờ vua', xiangqi: 'Cờ tướng', songky: 'Song Kỳ', ...Object.fromEntries(Object.entries(gameVariants).map(([mode, config])=>[mode,config.name])) }
const modes = { casual: 'Đấu thường', ranked: 'Xếp hạng Elo', ai: 'Đấu với máy' }
const quality = { best: 'Tốt nhất', good: 'Tốt', inaccuracy: 'Thiếu chính xác', mistake: 'Sai lầm', blunder: 'Sai lầm nghiêm trọng' }

function date(value) {
  const timestamp = Date.parse(value)
  return Number.isFinite(timestamp) ? dateFormat.format(timestamp) : '—'
}

function duration(ms) {
  if (!Number.isFinite(ms)) return '—'
  const seconds = Math.floor(ms / 1000)
  if (seconds < 60) return (Math.round(ms / 100) / 10).toLocaleString('vi-VN') + ' giây'
  return Math.floor(seconds / 60) + ' phút ' + seconds % 60 + ' giây'
}

function clock(value) {
  if (!value) return '—'
  const seconds = Math.ceil(value.main_ms / 1000)
  const main = Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
  return value.periods ? main + ' · ' + value.periods + ' kỳ' : main
}

function paragraph(text, options = {}) {
  return new Paragraph({ children: [new TextRun({ text, font: 'Arial' })], spacing: { after: 120 }, ...options })
}

function section(text) {
  return paragraph(text, { heading: HeadingLevel.HEADING_1, keepNext: true })
}

function table(headers, rows, widths) {
  function row(values, index, header = false) {
    return new TableRow({
      tableHeader: header, cantSplit: true,
      children: values.map((value, col) => new TableCell({
        width: { size: widths[col], type: WidthType.DXA },
        shading: { fill: header ? '204538' : index % 2 ? 'F1F5F0' : 'FFFFFF' },
        margins: { top: 75, bottom: 75, left: 95, right: 95 },
        children: [new Paragraph({
          spacing: { before: 0, after: 0 },
          alignment: AlignmentType.LEFT,
          children: [new TextRun({ text: String(value ?? '—'), font: 'Arial', color: header ? 'FFFFFF' : '202D26', bold: header, size: 19 })]
        })]
      }))
    })
  }
  const border = { style: BorderStyle.SINGLE, size: 3, color: 'CEDBD2' }
  return new Table({
    width: { size: widths.reduce((sum, width) => sum + width, 0), type: WidthType.DXA },
    columnWidths: widths, layout: TableLayoutType.FIXED,
    borders: { top: border, bottom: border, insideHorizontal: border, left: border, right: border,
      insideVertical: { style: BorderStyle.NONE } },
    rows: [row(headers, 0, true), ...rows.map((values, index) => row(values, index))]
  })
}

function rating(player) {
  if (player?.rating_after != null) return player.rating_before + ' → ' + player.rating_after
  if (player?.rating_at_start != null) return String(player.rating_at_start)
  return '—'
}

export async function createMatchWord(record, { roomCode, names }) {
  const opening = record.opening_name ? [record.eco_code, record.opening_name].filter(Boolean).join(' · ') : '—'
  const status = record.outcome?.label || 'Ván đang diễn ra'
  const details = [
    ['Mã ván', record.match_id], ['Mã bàn', roomCode],
    ['Loại cờ', gameNames[record.game_type] || record.game_type],
    ['Biến thể', variants[record.variant] || record.variant],
    ['Chế độ', modes[record.game_mode] || '—'], ['Đồng hồ', record.time_control?.label || '—'],
    ['Bắt đầu theo giờ Việt Nam', date(record.start_time)], ['Kết thúc theo giờ Việt Nam', date(record.end_time)],
    ['Thời lượng', duration(record.total_duration)], ['Nước đi đã ghi', record.ply], ['Khai cuộc', opening]
  ]
  const sides = ['r', 'b']
  const labels = ['go','gomoku','renju','othello'].includes(record.game_type) ? { r:'Đen', b:'Trắng' } : { r:'Đỏ', b:'Lam' }
  const notationRows = record.move_list.map((move, i) => {
    const tags = [move.capture && 'Ăn quân', move.check && 'Chiếu', move.promotion && 'Phong cấp', quality[move.analysis?.quality]].filter(Boolean)
    return [
      move.ply ?? i + 1, labels[move.side ?? (i % 2 ? 'b' : 'r')],
      move.notation || (typeof move.from === 'number' && typeof move.to === 'number'
        ? square(move.from) + '–' + square(move.to) : '—'),
      duration(move.move_think_time), clock(move.remaining_time?.r), clock(move.remaining_time?.b), tags.join(', ') || '—'
    ]
  })
  const content = [
    paragraph('Hồ sơ ván đấu Song Kỳ', { style: 'Title', keepNext: true }),
    paragraph(status),
    section('Thông tin ván đấu'),
    table(['Hạng mục', 'Chi tiết'], details, [2830, 6070]),
    section('Kỳ thủ và kết quả'),
    table(['Phe', 'Kỳ thủ', 'Elo', 'Khớp máy'], sides.map(side => [
      labels[side], names[side] || '—', rating(record.players?.[side]),
      record.outcome && record.accuracy_percentage?.[side] != null ? record.accuracy_percentage[side] + '%' : '—'
    ]), [1120, 4130, 1860, 1790]),
    section('Diễn biến nước đi')
  ]
  if (notationRows.length) {
    content.push(table(['Lượt', 'Phe', 'Nước đi', 'Suy nghĩ', 'Giờ '+labels.r, 'Giờ '+labels.b, 'Ghi chú'],
      notationRows, [650, 850, 1550, 1330, 1080, 1080, 2360]))
  } else content.push(paragraph('Ván chưa có nước đi được ghi.'))
  const statistics = sides.map(side => {
    const counts = record.request_counts?.[side]
    return [labels[side], counts?.draw ?? '—', counts?.takeback ?? '—', counts?.pause ?? '—']
  })
  content.push(section('Yêu cầu trong trận'), table(['Phe', 'Đề nghị hòa', 'Xin đi lại', 'Xin tạm dừng'], statistics, [1300, 2500, 2450, 2650]))
  if (record.outcome && record.evaluation_score?.red != null) {
    content.push(section('Đánh giá thế cờ'))
    content.push(paragraph('Điểm cuối theo góc nhìn Đỏ là ' + record.evaluation_score.red +
      ' centipawn. Tỷ lệ khớp máy dựa trên điểm đánh giá vật chất và vị trí tại độ sâu một nước.'))
  }
  if (record.board_state_format === 'FEN' && record.board_state) {
    content.push(section('Thế cờ cuối'), paragraph(record.board_state))
  }
  return Packer.toBuffer(new Document({
    creator: 'Song Kỳ', title: 'Hồ sơ ván đấu Song Kỳ',
    styles: {
      default: { document: { run: { font: 'Arial', size: 21, color: '202D26' } } },
      paragraphStyles: [
        { id: 'Title', name: 'Title', basedOn: 'Normal',
          run: { font: 'Arial', size: 46, bold: true, color: '000000' }, paragraph: { spacing: { after: 210 } } },
        { id: 'Heading1', name: 'Heading 1', basedOn: 'Normal',
          run: { font: 'Arial', size: 27, bold: true, color: '19392E' }, paragraph: { spacing: { before: 250, after: 110 }, keepNext: true } }
      ]
    },
    sections: [{
      properties: { page: { size: { width: 11907, height: 16840 }, margin: { left: 1480, right: 1480, top: 1250, bottom: 1250 } } },
      children: content
    }]
  }))
}
