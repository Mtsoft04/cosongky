const entry = (name, symbol, detail, family, width, height = width) => ({ name, symbol, detail, family, width, height })
export const variants = Object.freeze({
  shogi: entry('Shogi', '将', 'Phong cấp và thả quân đã bắt', 'royal', 9),
  janggi: entry('Janggi', '將', 'Cung chéo và pháo nhảy qua ngòi', 'royal', 9, 10),
  makruk: entry('Makruk', '♝', 'Cờ Thái với tốt phong cấp ở hàng sáu', 'royal', 8),
  sittuyin: entry('Sittuyin', '♜', 'Cờ Myanmar với lượt bày quân riêng', 'royal', 8),
  go: entry('Cờ vây', '●', 'Bao vây, bắt quân và tính diện tích', 'stones', 19),
  caro: entry('Cờ Caro', '×', 'Nối năm quân, tránh bị chặn hai đầu', 'stones', 19),
  gomoku: entry('Gomoku', '五', 'Nối từ năm quân trở lên', 'stones', 15),
  renju: entry('Renju', '連', 'Nối năm quân với luật cấm bên Đen', 'stones', 15),
  othello: entry('Othello', '◐', 'Kẹp và lật quân', 'stones', 8),
  hex: entry('Cờ Hex', '⬡', 'Nối hai cạnh đối diện', 'stones', 11),
  draughts: entry('Cờ đam quốc tế', '⛀', 'Bắt nhiều quân nhất trên bàn 10 × 10', 'draughts', 10),
  checkers: entry('Cờ đam Anh Mỹ', '⛂', 'Nhảy ăn quân trên bàn 8 × 8', 'draughts', 8),
  chinese: entry('Cờ nhảy Trung Quốc', '✶', 'Đưa quân qua bàn sao sáu cánh', 'star', 17),
  oaq: entry('Ô ăn quan', '•', 'Rải quân, thu dân và quan', 'sowing', 6, 2),
  kalah: entry('Kalah', '◉', 'Rải hạt vào kho của mình', 'sowing', 6, 2),
  oware: entry('Oware', '⠿', 'Thu các hố đối thủ có hai hoặc ba hạt', 'sowing', 6, 2),
  bao: entry('Bao la kujifunza', '⊚', 'Biến thể Bao bốn hàng dành cho người mới', 'sowing', 8, 4)
})

export const directions = [[1,0],[0,1],[-1,0],[0,-1]]
export const diagonal = [[1,1],[1,-1],[-1,1],[-1,-1]]
export const adjacent = [...directions,...diagonal]
export const other = side => side === 'r' ? 'b' : 'r'
export const names = { r:'Đỏ', b:'Lam', g:'Lục', y:'Vàng', p:'Tím', c:'Cam' }
const blackWhiteModes = new Set(['go','gomoku','renju','othello'])
export const gameSideName = (mode,side) => blackWhiteModes.has(mode) ? (side==='r'?'Đen':'Trắng') : names[side]
export function geometry(width, height) {
  const x = index => index % width
  const y = index => Math.floor(index / width)
  const at = (col,row) => col>=0 && col<width && row>=0 && row<height ? row*width+col : -1
  const near = (index, steps) => steps.map(([dx,dy])=>at(x(index)+dx,y(index)+dy)).filter(i=>i>=0)
  return { width,height,x,y,at,near }
}
export const validIndex = (index, board) => Number.isInteger(index) && index >= 0 && index < board.length
export const label = (index,width) => String.fromCharCode(65+index%width) + (Math.floor(index/width)+1)
export const win = (winner, reason, detail, scores) => ({
  winner, reason, label: (winner==='draw' ? 'Hòa' : (names[winner] || winner)+' thắng') + ': '+detail+'.', ...(scores ? {scores} : {})
})

export const variantGuides = {
  shogi: [
    'Bàn 9 × 9. Đi quân để chiếu hết Vua đối phương. Khi quân đi vào, đi trong hoặc rời ba hàng cuối, một số quân có thể phong cấp. Tốt và Hương ở hàng cuối, Mã ở hai hàng cuối buộc phải phong cấp.',
    'Để thả quân, chọn trong khay quân đã bắt rồi chọn ô trống. Quân được thả ở dạng chưa phong cấp. Tốt chưa phong cấp cùng phe không được đứng trên cùng một cột, và không được thả Tốt để chiếu hết ngay.'
  ],
  janggi: [
    'Bàn 9 × 10 có hai cung và không có sông. Tướng và Sĩ đi một bước dọc theo đường trong cung. Mã và Tượng có thể bị cản chân.',
    'Pháo phải nhảy qua đúng một quân khác Pháo để đi hoặc ăn. Pháo không ăn Pháo. Có thể bỏ lượt khi không bị chiếu. Hai Tướng tiếp tục đối mặt sau lượt đáp trả thì hòa.'
  ],
  makruk: [
    'Tốt bắt đầu ở hàng ba và tự phong thành Met khi tới hàng sáu tính từ phía mình. Met đi chéo một ô. Khon đi chéo một ô hoặc tiến thẳng một ô.',
    'Chiếu hết để thắng. Khi không còn Tốt chưa phong, bộ đếm nước áp dụng giới hạn tàn cuộc theo quân còn trên bàn.'
  ],
  sittuyin: [
    'Tốt đã bày sẵn. Hai bên lần lượt bày các quân còn lại trong ba hàng phía mình. Xe phải đặt ở hàng cuối. Đỏ đi trước sau khi bày xong.',
    'Khi không còn Tướng phụ, Tốt ở đường chéo phía đối thủ có thể phong cấp tại chỗ hoặc sang ô chéo kề. Tốt cuối cùng có thể phong ở vị trí bất kỳ. Nước phong cấp không được ăn quân, tấn công quân hoặc gây chiếu.'
  ],
  go: [
    'Đen đi trước trên bàn 19 × 19. Quân hoặc nhóm hết khí bị bắt. Một nước đi không được tự sát hoặc tạo lại thế bàn đã xuất hiện.',
    'Hai lượt bỏ liên tiếp mở chấm điểm. Chọn nhóm quân chết, rồi hai bên đồng ý với cách đánh dấu hoặc tiếp tục đánh. Điểm bằng quân sống cộng đất bao quanh, Trắng có thêm 7,5 điểm.'
  ],
  caro: ['Xếp đúng năm dấu liên tiếp theo hàng ngang, dọc hoặc chéo. Chuỗi cần ít nhất một đầu mở. Mép bàn và dấu đối phương đều chặn đầu.'],
  gomoku: ['Đen đi trước. Xếp từ năm quân liên tiếp theo hàng ngang, dọc hoặc chéo để thắng.'],
  renju: ['Ván dùng khai cuộc tự do. Đen cần đúng năm quân liên tiếp và bị cấm tạo hàng dài hơn năm, hai bộ bốn hoặc hai bộ ba mở hợp lệ. Trắng thắng với chuỗi từ năm quân.'],
  othello: ['Đặt quân sao cho kẹp được ít nhất một dãy quân đối thủ. Tất cả dãy hợp lệ bị lật. Hệ thống tự bỏ lượt khi không thể đi. Khi cả hai hết nước, bên nhiều quân hơn thắng.'],
  hex: ['Đỏ nối hai mép trên và dưới. Lam nối hai mép trái và phải. Một đường nối chỉ tính khi các quân cùng màu tiếp giáp theo cạnh.'],
  draughts: ['Quân thường đi chéo tiến và có thể ăn chéo cả tiến lẫn lùi. Vua đi xa trên đường chéo. Chọn lần lượt từng điểm đáp để đi hết chuỗi bắt được nhiều quân nhất.'],
  checkers: ['Quân thường đi và ăn chéo tiến. Vua đi và ăn chéo cả hai hướng, mỗi lần một bước hoặc một cú nhảy. Phải ăn khi có thể. Một chuỗi ăn kết thúc nếu quân thường vừa phong Vua.'],
  chinese: ['Đi một bước đến lỗ liền kề hoặc nhảy qua quân bất kỳ sang lỗ trống. Có thể nhảy nhiều lần trong một lượt. Đưa đủ quân sang cánh đối diện để thắng. Bàn online có hai ghế. Trong Tập luyện, chọn Cùng thiết bị cho 2–6 người.'],
  oaq: ['Chọn một ô dân của bạn và hướng rải. Rải tiếp khi gặp ô dân có quân. Sau một ô trống, có thể ăn quân ở ô kế tiếp. Ván kết thúc khi thu cả hai quan. Một quan tính mười điểm, một dân tính một điểm.'],
  kalah: ['Chọn hố của mình để rải hạt. Bỏ qua kho đối thủ. Vào kho mình ở hạt cuối thì được thêm lượt. Nếu hạt cuối vào hố trống bên mình và hố đối diện có hạt thì thu cả hai hố.'],
  oware: ['Chọn hố của mình để rải. Nếu hạt cuối khiến hố đối thủ có hai hoặc ba hạt, thu hố này và các hố liền trước có hai hoặc ba hạt. Phải tiếp hạt nếu có thể khi đối thủ trống hàng, và không thu hết hàng đối phương.'],
  bao: ['Bao la kujifunza bắt đầu với hai hạt mỗi hố. Chọn hố có ít nhất hai hạt và hướng rải. Nếu có thể ăn ở hàng trong thì phải ăn. Nếu không thể ăn, ưu tiên bắt đầu ở hàng trong. Hết hạt ở hàng trong hoặc hết nước đi thì thua.']
}
