import React from 'react';
import { motion, AnimatePresence } from 'motion/react';

export const SPRING_TACTILE = {
  type: 'spring' as const,
  stiffness: 460,
  damping: 28,
  mass: 0.65,
};

export const EASE_SETTLE: [number, number, number, number] = [0.16, 1, 0.3, 1];

interface TactileButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  children: React.ReactNode;
}

export const TactileButton: React.FC<TactileButtonProps> = ({
  children,
  className = '',
  disabled,
  ...rest
}) => {
  return (
    <motion.button
      whileHover={disabled ? undefined : { y: -1.5, scale: 1.02 }}
      whileTap={disabled ? undefined : { scale: 0.96, y: 0.5 }}
      transition={SPRING_TACTILE}
      disabled={disabled}
      className={className}
      {...(rest as React.ComponentProps<typeof motion.button>)}
    >
      {children}
    </motion.button>
  );
};

interface FlowPageTransitionProps {
  routeKey: string;
  lowEnd?: boolean;
  children: React.ReactNode;
}

export const FlowPageTransition: React.FC<FlowPageTransitionProps> = ({
  routeKey,
  lowEnd = false,
  children,
}) => {
  if (lowEnd) {
    return <div className="w-full">{children}</div>;
  }

  return (
    <AnimatePresence mode="wait">
      <motion.div
        key={routeKey}
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -6 }}
        transition={{ duration: 0.18, ease: EASE_SETTLE }}
        className="w-full"
      >
        {children}
      </motion.div>
    </AnimatePresence>
  );
};

interface RevealBlockProps {
  children: React.ReactNode;
  className?: string;
  delay?: number;
}

export const RevealBlock: React.FC<RevealBlockProps> = ({
  children,
  className = '',
  delay = 0,
}) => {
  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28, delay, ease: EASE_SETTLE }}
      className={className}
    >
      {children}
    </motion.div>
  );
};

interface CartridgeInsertFrameProps {
  children: React.ReactNode;
  className?: string;
  keyId: string;
}

export const CartridgeInsertFrame: React.FC<CartridgeInsertFrameProps> = ({
  children,
  className = '',
  keyId,
}) => {
  return (
    <AnimatePresence mode="wait">
      <motion.div
        key={keyId}
        initial={{ opacity: 0, y: -10, scale: 0.985 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 8, scale: 0.985 }}
        transition={{ duration: 0.22, ease: EASE_SETTLE }}
        className={className}
      >
        {children}
      </motion.div>
    </AnimatePresence>
  );
};

interface SlideDrawerProps {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
}

export const SlideDrawer: React.FC<SlideDrawerProps> = ({
  open,
  onClose,
  title,
  children,
}) => {
  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-end md:items-stretch md:justify-end"
          role="dialog"
          aria-modal="true"
          aria-label={title}
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/60"
          />
          <motion.div
            initial={{ y: '100%', opacity: 0.9 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: '100%', opacity: 0.9 }}
            transition={SPRING_TACTILE}
            className="relative z-10 w-full max-h-[84vh] md:max-h-full md:w-[420px] rounded-t-2xl md:rounded-none md:rounded-l-xl bg-[#14161C] dark:bg-[#14161C] text-[#F4F4F5] border-t md:border-t-0 md:border-l border-white/10 flex flex-col overflow-hidden"
          >
            <div className="md:hidden w-10 h-1 bg-[#3F444E] rounded-full mx-auto mt-3 mb-1 shrink-0" />
            {children}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
