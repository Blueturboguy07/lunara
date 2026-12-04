// Day labels as the Today date strip writes them (en-US: "Monday, November 23").
// lastMon..lastWed: Monday to Wednesday of last week (7 to 15 days ago), the demo period.
// today: today's label (its cell adds ", today").
var DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
function label(d) {
  return DAYS[d.getDay()] + ', ' + MONTHS[d.getMonth()] + ' ' + d.getDate()
}
function daysFrom(base, n) {
  var d = new Date(base.getTime())
  d.setDate(d.getDate() + n)
  return d
}
var now = new Date()
var mondayOffset = (now.getDay() + 6) % 7
var lastMonday = daysFrom(now, -mondayOffset - 7)
output.lastMon = label(lastMonday)
output.lastTue = label(daysFrom(lastMonday, 1))
output.lastWed = label(daysFrom(lastMonday, 2))
output.today = label(now)
