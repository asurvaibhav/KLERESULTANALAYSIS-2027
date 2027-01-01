import type { Transition, Variants } from 'framer-motion';

export const MOTION_DURATIONS = {
  fast: 0.15,
  base: 0.24,
  slow: 0.4,
} as const;

export const MOTION_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

export const MOTION_SPRING: Transition = {
  type: 'spring',
  stiffness: 380,
  damping: 30,
};

export function getPageVariants(reducedMotion: boolean | null): Variants {
  if (reducedMotion) {
    return {
      initial: { opacity: 0 },
      animate: { opacity: 1, transition: { duration: MOTION_DURATIONS.fast } },
      exit: { opacity: 0, transition: { duration: MOTION_DURATIONS.fast } },
    };
  }
  return {
    initial: { opacity: 0, y: 8 },
    animate: {
      opacity: 1,
      y: 0,
      transition: { duration: MOTION_DURATIONS.base, ease: MOTION_EASE },
    },
    exit: {
      opacity: 0,
      y: -4,
      transition: { duration: MOTION_DURATIONS.fast, ease: MOTION_EASE },
    },
  };
}

export function getStaggerContainerVariants(
  reducedMotion: boolean | null,
  stagger = 0.05
): Variants {
  return {
    initial: {},
    animate: {
      transition: {
        staggerChildren: reducedMotion ? 0 : stagger,
      },
    },
  };
}

export function getStaggerItemVariants(
  reducedMotion: boolean | null
): Variants {
  if (reducedMotion) {
    return {
      initial: { opacity: 0 },
      animate: { opacity: 1, transition: { duration: MOTION_DURATIONS.fast } },
    };
  }
  return {
    initial: { opacity: 0, y: 12 },
    animate: {
      opacity: 1,
      y: 0,
      transition: { duration: MOTION_DURATIONS.base, ease: MOTION_EASE },
    },
  };
}

export function getModalPanelVariants(
  reducedMotion: boolean | null
): Variants {
  if (reducedMotion) {
    return {
      initial: { opacity: 0 },
      animate: { opacity: 1, transition: { duration: MOTION_DURATIONS.fast } },
      exit: { opacity: 0, transition: { duration: MOTION_DURATIONS.fast } },
    };
  }
  return {
    initial: { opacity: 0, scale: 0.96 },
    animate: {
      opacity: 1,
      scale: 1,
      transition: MOTION_SPRING,
    },
    exit: {
      opacity: 0,
      scale: 0.97,
      transition: { duration: MOTION_DURATIONS.fast, ease: MOTION_EASE },
    },
  };
}

export function getDrawerPanelVariants(
  reducedMotion: boolean | null
): Variants {
  if (reducedMotion) {
    return {
      initial: { opacity: 0 },
      animate: { opacity: 1, transition: { duration: MOTION_DURATIONS.fast } },
      exit: { opacity: 0, transition: { duration: MOTION_DURATIONS.fast } },
    };
  }
  return {
    initial: { opacity: 0, x: 40 },
    animate: {
      opacity: 1,
      x: 0,
      transition: { duration: MOTION_DURATIONS.base, ease: MOTION_EASE },
    },
    exit: {
      opacity: 0,
      x: 32,
      transition: { duration: MOTION_DURATIONS.fast, ease: MOTION_EASE },
    },
  };
}

export function getDropdownVariants(
  reducedMotion: boolean | null
): Variants {
  if (reducedMotion) {
    return {
      initial: { opacity: 0 },
      animate: { opacity: 1, transition: { duration: 0.12 } },
      exit: { opacity: 0, transition: { duration: 0.1 } },
    };
  }
  return {
    initial: { opacity: 0, scale: 0.96, y: -4 },
    animate: {
      opacity: 1,
      scale: 1,
      y: 0,
      transition: { duration: MOTION_DURATIONS.fast, ease: MOTION_EASE },
    },
    exit: {
      opacity: 0,
      scale: 0.96,
      y: -4,
      transition: { duration: 0.12, ease: MOTION_EASE },
    },
  };
}
