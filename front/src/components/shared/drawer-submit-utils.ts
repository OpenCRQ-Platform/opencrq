/**
 * Whether a submit event asked to save. A button that declares no `type` submits the form it sits
 * in, so one rendered by a component set inside a drawer would save and close it. A submission with
 * no submitter is the Enter key, which does mean to save.
 */
export const isDeliberateSubmit = (submitter: Element | null): boolean =>
  submitter === null || submitter.getAttribute('type') === 'submit';
