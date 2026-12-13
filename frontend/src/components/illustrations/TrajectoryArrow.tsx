interface TrajectoryArrowProps {
  className?: string
}

export function TrajectoryArrow({ className }: TrajectoryArrowProps) {
  return (
    <svg
      viewBox="0 0 220 96"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <path
        d="M8 76c34 0 40-56 84-56s60 56 112 4"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
        className="text-teal-500"
      />
      <path
        d="m184 20 20 4-10 18"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="text-coral-500"
      />
      <circle
        cx="104"
        cy="48"
        r="6"
        stroke="currentColor"
        strokeWidth="3"
        className="text-coral-500"
      />
    </svg>
  )
}
