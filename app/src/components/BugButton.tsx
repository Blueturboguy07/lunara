import { useEffect, useRef } from 'react'
import { sawPage, type ReportPage } from '../lib/bugReport'

/**
 * The round button "Report a Bug" at the top right of a page. `page` goes with a
 * report, so give it only on the pages that every person has (lib/bugReport.ts).
 * `corner`: a page with no bar at the top.
 */
export function BugButton({ page, corner }: { page?: ReportPage; corner?: boolean }) {
  const place = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    if (page) sawPage(page)
    return PublikReport.mount({ target: place.current })
  }, [page])

  return <span ref={place} className={corner ? 'bug-button bug-button-corner' : 'bug-button'} />
}
