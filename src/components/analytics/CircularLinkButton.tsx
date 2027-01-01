import React from 'react';
import { ArrowUpRight } from 'lucide-react';

export interface CircularLinkButtonProps {
  onClick?: () => void;
  ariaLabel: string;
}

export const CircularLinkButton: React.FC<CircularLinkButtonProps> = ({
  onClick,
  ariaLabel,
}) => {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={ariaLabel}
      className="w-10 h-10 rounded-full bg-[#F4F4F5] border border-[#ECECEC] flex items-center justify-center text-[#1A1A1A] hover:bg-[#FDE7C7] hover:text-[#C96E10] transition-colors duration-180 focus:outline-none focus:ring-2 focus:ring-[#F59A33]"
    >
      <ArrowUpRight className="w-[18px] h-[18px] stroke-[1.75]" />
    </button>
  );
};
