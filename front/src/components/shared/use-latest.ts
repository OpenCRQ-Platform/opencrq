import { useEffect, useRef } from 'react';

/** A getter of the value the latest render gave, for a callback that runs after later renders. */
export const useLatest = <T>(value: T): (() => T) => {
  const latest = useRef(value);
  useEffect(() => {
    latest.current = value;
  });
  return () => latest.current;
};
