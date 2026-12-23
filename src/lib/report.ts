// What to tell a student after sending a mistake report. status is null when the request never arrived.
export function reportResult(status: number | null): { sent: boolean; text: string } {
  if (status !== null && status >= 200 && status < 300) return { sent: true, text: 'Thanks, your report was sent.' }
  if (status === null) return { sent: false, text: 'Could not send. Check your connection and try again.' }
  // api/issue.js answers 503 when the site has nowhere to file reports.
  if (status === 503) return { sent: false, text: 'Reports are not switched on for this site, so nothing was sent.' }
  return { sent: false, text: 'The report could not be filed. Try again later.' }
}
