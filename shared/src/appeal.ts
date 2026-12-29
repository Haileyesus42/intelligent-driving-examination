import type { Actor, Appeal, AppealAction, AppealStage, Fault, Measurement, ReasonCode } from './domain.js';
import { DomainError } from './errors.js';

export const MIN_ARGUMENT_LENGTH = 15;

/** Two measurements from independent sources are said to agree within this many centimetres. */
export const AGREEMENT_CM = 3;

/**
 * The AI challenger, as a deterministic function of the evidence.
 * It can only question an override. It never decides anything, and its output is advisory text.
 * A language model can later replace this function, but must keep the same signature and the same
 * guarantee: the result of an appeal depends on evidence and two human decisions, never on its text.
 */
export function challenge(fault: Fault, reasonCode: ReasonCode): string {
  const used = fault.measurements.filter((m) => m.used && m.valueCm !== undefined);
  const list = used.map((m) => `${m.source} says ${m.valueCm} cm`).join('; ');
  const spread = used.length > 1 ? Math.max(...used.map((m) => m.valueCm!)) - Math.min(...used.map((m) => m.valueCm!)) : 0;
  const agree = used.length > 1 && spread <= AGREEMENT_CM;

  switch (reasonCode) {
    case 'measurement':
      return agree
        ? `${list}. These independent sources agree within ${spread} cm. Which of them do you dispute, and what in the frame at that moment shows the measurement is wrong?`
        : `${list}. The sources differ by ${spread} cm, which is above the ${AGREEMENT_CM} cm agreement limit. Say which source you consider reliable and why.`;
    case 'camera': {
      const cams = fault.measurements.filter((m) => /camera/i.test(m.source));
      const q = cams.map((m) => `${m.source}: ${m.quality}`).join('; ') || 'no camera quality data';
      return `Recorded camera quality: ${q}. ${used.some((m) => /gps/i.test(m.source)) ? 'GPS does not depend on the camera and records the same event. ' : ''}Which part of the view do you consider unclear?`;
    }
    case 'rule':
      return `Rule ${fault.ruleId} applies a tolerance of ${fault.toleranceCm ?? 0} cm. If the examination directive allows a different tolerance, cite the clause so it can be checked and the rule set corrected.`;
    default:
      return 'The reason does not point to any evidence in the record. Cite a camera, a time or a measurement that supports overturning this fault.';
  }
}

export interface Transition {
  stage: AppealStage;
  appeal: Appeal;
  /** Set when the transition makes the fault stop counting. */
  overturnFault: boolean;
}

function need(cond: boolean, code: string, message: string, status = 409): void {
  if (!cond) throw new DomainError(code, message, status);
}

/**
 * The appeal state machine. Every rule that keeps an override accountable lives here.
 *  - Only the assigned first reviewer can uphold, propose, withdraw or escalate.
 *  - A proposed override never takes effect alone: it must be escalated and approved by a
 *    second reviewer who is a different person.
 *  - An approved override is the only way a confirmed fault stops counting after review.
 */
export function transition(appeal: Appeal, fault: Fault, action: AppealAction, actor: Actor): Transition {
  const next: Appeal = { ...appeal };
  let overturnFault = false;

  switch (action.type) {
    case 'uphold':
      need(actor.role === 'reviewer' && actor.id === appeal.reviewerId, 'forbidden', 'Only the assigned reviewer can do this', 403);
      need(appeal.stage === 'review', 'bad_stage', 'The fault can only be upheld before an override is proposed');
      next.stage = 'upheld';
      break;
    case 'propose': {
      need(actor.role === 'reviewer' && actor.id === appeal.reviewerId, 'forbidden', 'Only the assigned reviewer can do this', 403);
      need(appeal.stage === 'review', 'bad_stage', 'An override can only be proposed at the review stage');
      need(action.text.trim().length >= MIN_ARGUMENT_LENGTH, 'argument_too_short', `Write at least ${MIN_ARGUMENT_LENGTH} characters explaining what the evidence shows`, 422);
      next.stage = 'challenged';
      next.override = {
        reasonCode: action.reasonCode,
        cite: action.cite,
        text: action.text.trim(),
        objection: challenge(fault, action.reasonCode),
      };
      break;
    }
    case 'withdraw':
      need(actor.role === 'reviewer' && actor.id === appeal.reviewerId, 'forbidden', 'Only the assigned reviewer can do this', 403);
      need(appeal.stage === 'challenged', 'bad_stage', 'There is no proposed override to withdraw');
      next.stage = 'upheld';
      break;
    case 'escalate':
      need(actor.role === 'reviewer' && actor.id === appeal.reviewerId, 'forbidden', 'Only the assigned reviewer can do this', 403);
      need(appeal.stage === 'challenged', 'bad_stage', 'There is no proposed override to escalate');
      next.stage = 'escalated';
      break;
    case 'second_decide':
      need(actor.role === 'second_reviewer', 'forbidden', 'Only a second reviewer can decide an escalated override', 403);
      need(appeal.stage === 'escalated', 'bad_stage', 'This appeal is not waiting for a second reviewer');
      need(actor.id === appeal.secondReviewerId, 'forbidden', 'This override was assigned to a different second reviewer', 403);
      need(actor.id !== appeal.reviewerId, 'same_person', 'The second reviewer must be a different person', 403);
      next.stage = action.decision === 'approve' ? 'approved' : 'rejected';
      overturnFault = action.decision === 'approve';
      break;
  }
  return { stage: next.stage, appeal: next, overturnFault };
}

export function agreement(measurements: readonly Measurement[]): { agree: boolean; spreadCm: number } {
  const v = measurements.filter((m) => m.used && m.valueCm !== undefined).map((m) => m.valueCm!);
  if (v.length < 2) return { agree: false, spreadCm: 0 };
  const spreadCm = Math.max(...v) - Math.min(...v);
  return { agree: spreadCm <= AGREEMENT_CM, spreadCm };
}
