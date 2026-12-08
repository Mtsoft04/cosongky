const control = (label, main_ms, increment_ms = 0, delay_ms = 0, periods = 0, period_ms = 0) =>
  ({ label, main_ms, increment_ms, delay_ms, periods, period_ms })

export const timeControls = Object.freeze({
  none: control('Không giới hạn', null),
  bullet: control('1 phút · Bullet', 60000),
  blitz: control('3 phút + 2 giây · Blitz', 180000, 2000),
  rapid: control('10 phút + 3 giây', 600000, 3000),
  delay: control('10 phút, trễ 5 giây', 600000, 0, 5000),
  byo: control('10 phút + 3 kỳ × 30 giây', 600000, 0, 0, 3, 30000),
  classical: control('60 phút', 3600000)
})
