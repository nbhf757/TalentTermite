// Talent shield logo (green shield, white "A" cut, charcoal point). Same art as public/icon.svg.
export default function ShieldLogo({ size = 28 }: { size?: number }) {
  return (
    <span className="brand-logo" aria-hidden="true" style={{ width: size, height: size }}>
      <svg viewBox="0 20 492 572" width={size * 0.78} height={size * 0.78}>
        <path d="M15 100 247 30 480 100 434 447 314 100H180L64 447Z" fill="#97c147" />
        <path d="M247 210 357 535Q305 572 247 582 189 572 140 535Z" fill="#333" />
      </svg>
    </span>
  );
}
