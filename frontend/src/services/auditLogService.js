// audit log service retrieving chronological activity records and version restorations

import { request } from './apiClient'

/**
 * fetches the append-only audit trail and ta activity summary for an assignment.
 * @param {string} examId - assignment slug or id
 * @param {Object} [filter]
 * @param {string} [filter.studentUid]
 * @param {string} [filter.qid]
 * @param {string} [filter.grader]
 * @param {string} [filter.actionType]
 * @param {number} [filter.limit]
 * @returns {Promise<{ events: Array, summary: Object }>}
 */
export async function fetchAuditTrail(examId, filter = {}) {
  const params = new URLSearchParams()
  const student = filter.student ?? filter.studentUid
  if (student) params.set('student', student)
  if (filter.qid) params.set('qid', filter.qid)
  if (filter.grader) params.set('grader', filter.grader)
  if (filter.before) params.set('before', filter.before)
  if (filter.limit) params.set('limit', String(filter.limit))
  const qs = params.toString()
  return request(`/assignments/${examId}/audit${qs ? `?${qs}` : ''}`)
}

/**
 * restores a prior grade/comment/rubric state by appending a recovery event.
 * @param {string} examId - assignment slug or id
 * @param {string} eventId - historical audit event ID
 * @returns {Promise<any>}
 */
export async function restoreAuditEntry(examId, eventId) {
  return request(`/assignments/${examId}/audit/${eventId}/restore`, {
    method: 'POST',
  })
}
