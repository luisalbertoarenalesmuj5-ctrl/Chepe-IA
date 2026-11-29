import React, { useId } from 'react';

interface RobotMascotProps {
  size?: 'sm' | 'lg';
  festive?: boolean;
  className?: string;
}

export const RobotMascot: React.FC<RobotMascotProps> = ({
  size = 'lg',
  festive = false,
  className = '',
}) => {
  const isSmall = size === 'sm';
  const uid = useId().replace(/:/g, '');
  const haloId = `chepeHalo_${uid}`;
  const shellId = `chepeShell_${uid}`;
  const visorId = `chepeVisor_${uid}`;
  const crownId = `chepeCrown_${uid}`;
  const bodyId = `chepeBody_${uid}`;
  const glowId = `chepeGlow_${uid}`;
  const hatId = `chepeHat_${uid}`;
  const furId = `chepeFur_${uid}`;

  const ringStroke = festive ? '#FBBF24' : '#00D4FF';
  const accentColor = festive ? '#FDE68A' : '#00E5FF';
  const eyeColor = festive ? '#34D399' : '#00E5FF';
  const headphoneBody = festive ? '#065F46' : '#1D4ED8';
  const headphoneTrim = festive ? '#34D399' : '#60A5FA';
  const neckColor = festive ? '#064E3B' : '#1E3A8A';
  const shieldFill = festive ? '#041C18' : '#071333';
  const shieldStroke = festive ? '#FBBF24' : '#38BDF8';
  const shellStroke = festive ? '#6EE7B7' : '#6B94DF';

  return (
    <svg
      viewBox="0 0 300 300"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`${isSmall ? 'w-20 h-20' : 'w-52 h-52 sm:w-60 sm:h-60'} select-none ${className}`}
      aria-label={festive ? 'Mascota navideña oficial de CHEPE AI' : 'Mascota oficial de CHEPE AI'}
    >
      <defs>
        <radialGradient id={haloId} cx="50%" cy="54%" r="48%">
          {festive ? (
            <>
              <stop offset="0%" stopColor="#FBBF24" stopOpacity="0.42" />
              <stop offset="55%" stopColor="#059669" stopOpacity="0.24" />
              <stop offset="100%" stopColor="#059669" stopOpacity="0" />
            </>
          ) : (
            <>
              <stop offset="0%" stopColor="#00E5FF" stopOpacity="0.48" />
              <stop offset="65%" stopColor="#2563EB" stopOpacity="0.22" />
              <stop offset="100%" stopColor="#2563EB" stopOpacity="0" />
            </>
          )}
        </radialGradient>
        <linearGradient id={shellId} x1="80" y1="65" x2="220" y2="250" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="55%" stopColor={festive ? '#ECFDF5' : '#E2ECFF'} />
          <stop offset="100%" stopColor={festive ? '#A7F3D0' : '#A6C1F2'} />
        </linearGradient>
        <linearGradient id={visorId} x1="92" y1="100" x2="208" y2="175" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={festive ? '#052E2B' : '#0A183D'} />
          <stop offset="100%" stopColor={festive ? '#021210' : '#03091B'} />
        </linearGradient>
        <linearGradient id={crownId} x1="112" y1="22" x2="188" y2="78" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFE169" />
          <stop offset="55%" stopColor="#F59E0B" />
          <stop offset="100%" stopColor="#B45309" />
        </linearGradient>
        <linearGradient id={bodyId} x1="105" y1="195" x2="195" y2="285" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#F8FAFC" />
          <stop offset="100%" stopColor={festive ? '#86EFAC' : '#94B3E8'} />
        </linearGradient>
        <linearGradient id={hatId} x1="105" y1="12" x2="205" y2="80" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#E11D48" />
          <stop offset="55%" stopColor="#BE123C" />
          <stop offset="100%" stopColor="#881337" />
        </linearGradient>
        <linearGradient id={furId} x1="95" y1="62" x2="205" y2="85" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="100%" stopColor="#E2E8F0" />
        </linearGradient>
        <filter id={glowId} x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="4" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>

      {/* Halo glow */}
      <circle cx="150" cy="158" r="132" fill={`url(#${haloId})`} />
      <circle
        cx="150"
        cy="155"
        r="102"
        stroke={ringStroke}
        strokeOpacity="0.45"
        strokeWidth="2.5"
        filter={`url(#${glowId})`}
      />
      {festive && (
        <circle
          cx="150"
          cy="155"
          r="112"
          stroke="#10B981"
          strokeOpacity="0.28"
          strokeWidth="1.5"
          strokeDasharray="6 8"
        />
      )}

      {/* Torso */}
      <path
        d="M92 268C92 224 114 198 150 198C186 198 208 224 208 268"
        fill={`url(#${bodyId})`}
        stroke={festive ? '#059669' : '#4F79C7'}
        strokeWidth="2.5"
      />
      {/* Neck */}
      <rect x="132" y="182" width="36" height="22" rx="8" fill={neckColor} />

      {/* Festive Scarf Accent */}
      {festive && (
        <g>
          <path
            d="M114 198C128 207 172 207 186 198C188 206 184 214 176 216C158 220 142 220 124 216C116 214 112 206 114 198Z"
            fill="#BE123C"
            stroke="#FDE68A"
            strokeWidth="1.5"
          />
          <path
            d="M164 212L178 242L162 246L153 215Z"
            fill="#9F1239"
            stroke="#FDE68A"
            strokeWidth="1.2"
          />
        </g>
      )}

      {/* Chest Shield */}
      <path
        d="M150 212L178 224V244C178 260 165 271 150 277C135 271 122 260 122 244V224L150 212Z"
        fill={shieldFill}
        stroke={shieldStroke}
        strokeWidth="2.5"
      />
      {/* Stylized C Emblem */}
      <path
        d="M159 237C157 234 154 232 150 232C143 232 138 237 138 244C138 251 143 256 150 256C156 256 161 252 162 245H151"
        stroke={accentColor}
        strokeWidth="4"
        strokeLinecap="round"
        strokeLinejoin="round"
        filter={`url(#${glowId})`}
      />

      {/* Left & Right Ear Headphones */}
      <rect x="64" y="114" width="22" height="54" rx="11" fill={headphoneBody} stroke={headphoneTrim} strokeWidth="2" />
      <rect x="69" y="124" width="8" height="34" rx="4" fill={accentColor} filter={`url(#${glowId})`} />
      <rect x="214" y="114" width="22" height="54" rx="11" fill={headphoneBody} stroke={headphoneTrim} strokeWidth="2" />
      <rect x="223" y="124" width="8" height="34" rx="4" fill={accentColor} filter={`url(#${glowId})`} />

      {/* Head Shell */}
      <rect
        x="78"
        y="74"
        width="144"
        height="116"
        rx="44"
        fill={`url(#${shellId})`}
        stroke={shellStroke}
        strokeWidth="2.5"
      />

      {/* Visor */}
      <rect
        x="93"
        y="93"
        width="114"
        height="80"
        rx="30"
        fill={`url(#${visorId})`}
        stroke={shieldStroke}
        strokeOpacity="0.6"
        strokeWidth="2.2"
      />
      {/* Subtle Visor Glass Sheen */}
      <path
        d="M106 101C124 97 174 97 192 101"
        stroke="#FFFFFF"
        strokeOpacity="0.22"
        strokeWidth="2.5"
        strokeLinecap="round"
      />

      {/* Happy Glowing Eyes */}
      <path
        d="M114 134C116 121 134 121 136 134"
        stroke={eyeColor}
        strokeWidth="7"
        strokeLinecap="round"
        filter={`url(#${glowId})`}
      />
      <path
        d="M164 134C166 121 184 121 186 134"
        stroke={eyeColor}
        strokeWidth="7"
        strokeLinecap="round"
        filter={`url(#${glowId})`}
      />

      {/* Subtle Smile */}
      <path
        d="M138 152C144 158 156 158 162 152"
        stroke={festive ? '#FDE68A' : '#38BDF8'}
        strokeWidth="3.5"
        strokeLinecap="round"
        opacity="0.9"
      />

      {/* Crown or Refined Santa Hat */}
      {festive ? (
        <g>
          {/* Tail & Pom-Pom */}
          <path
            d="M108 68C113 30 144 16 174 22C195 26 212 40 218 58C207 54 196 54 188 60L188 70Z"
            fill={`url(#${hatId})`}
            stroke="#FDE68A"
            strokeOpacity="0.5"
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
          <circle cx="220" cy="60" r="10.5" fill={`url(#${furId})`} stroke="#CBD5E1" strokeWidth="1.5" />
          {/* Plush Fur Brim */}
          <rect
            x="98"
            y="64"
            width="104"
            height="19"
            rx="9.5"
            fill={`url(#${furId})`}
            stroke="#CBD5E1"
            strokeWidth="1.5"
          />
          {/* Gold Holly Clasp */}
          <path
            d="M112 67C107 59 112 52 120 58C125 51 132 58 126 67Z"
            fill="#059669"
            stroke="#A7F3D0"
            strokeWidth="1"
          />
          <circle cx="118" cy="65" r="3.4" fill="#F59E0B" />
          <circle cx="123" cy="63" r="2.6" fill="#EF4444" />
        </g>
      ) : (
        <g>
          <path
            d="M112 72L104 38L130 53L150 24L170 53L196 38L188 72Z"
            fill={`url(#${crownId})`}
            stroke="#FEF08A"
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <rect x="111" y="69" width="78" height="10" rx="4" fill="#D97706" stroke="#FDE047" strokeWidth="1.5" />
          <circle cx="104" cy="36" r="4.5" fill="#FDE047" />
          <circle cx="150" cy="22" r="5.5" fill="#FDE047" />
          <circle cx="196" cy="36" r="4.5" fill="#FDE047" />
          <circle cx="150" cy="56" r="4.5" fill="#EF4444" />
          <circle cx="129" cy="60" r="3.2" fill="#38BDF8" />
          <circle cx="171" cy="60" r="3.2" fill="#38BDF8" />
        </g>
      )}
    </svg>
  );
};
