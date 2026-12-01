export default function BrandLogo({ showTagline = false, compact = false }) {
  const iconSize = compact ? 30 : 34;

  return (
    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
      <svg
        width={iconSize}
        height={iconSize}
        viewBox="0 0 36 36"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
      >
        <rect width="36" height="36" rx="9" fill="#0F172A" />
        <path
          d="M10 8.5C10 7.67 10.67 7 11.5 7H22.5C23.33 7 24 7.67 24 8.5V28.2L21.5 26.5L19 28.2L16.5 26.5L14 28.2L11.5 26.5L10 27.6V8.5Z"
          fill="#FFFFFF"
        />
        <path
          d="M13 12.5H20.5"
          stroke="#CBD5E1"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
        <path
          d="M13 16H17.5"
          stroke="#CBD5E1"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
        <circle cx="24" cy="23.5" r="5.5" fill="#059669" stroke="#0F172A" strokeWidth="1.5" />
        <path
          d="M21.6 23.5L23.2 25.1L26.5 21.8"
          stroke="#FFFFFF"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>

      <div style={{ display: 'flex', flexDirection: 'column', lineHeight: 1.15 }}>
        <span
          style={{
            fontSize: compact ? '15px' : '16px',
            fontWeight: 700,
            letterSpacing: '-0.02em',
            color: '#0F172A',
          }}
        >
          VeriLedger <span style={{ color: '#4F46E5' }}>AI</span>
        </span>
        {showTagline && (
          <span style={{ fontSize: '11.5px', color: '#64748B', marginTop: 2 }}>
            Audit-grade expense intelligence
          </span>
        )}
      </div>
    </div>
  );
}
