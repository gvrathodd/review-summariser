import React, { useRef, useState } from "react";
import { motion, useMotionValue, useSpring, useTransform } from "framer-motion";

interface TiltCardProps {
  children: React.ReactNode;
  className?: string;
  onClick?: () => void;
  asButton?: boolean;
  tiltStrength?: number;
}

export function TiltCard({
  children,
  className = "",
  onClick,
  asButton = false,
  tiltStrength = 6,
}: TiltCardProps) {
  const ref = useRef<HTMLDivElement | null>(null);
  const mx = useMotionValue(0);
  const my = useMotionValue(0);
  const [spot, setSpot] = useState({ x: 50, y: 50, active: false });

  const rx = useSpring(useTransform(my, [-0.5, 0.5], [tiltStrength, -tiltStrength]), {
    stiffness: 260,
    damping: 24,
  });
  const ry = useSpring(useTransform(mx, [-0.5, 0.5], [-tiltStrength, tiltStrength]), {
    stiffness: 260,
    damping: 24,
  });

  function onMove(e: React.MouseEvent<HTMLDivElement>) {
    if (typeof window !== "undefined" && !window.matchMedia("(hover: hover)").matches) return;
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    mx.set(px - 0.5);
    my.set(py - 0.5);
    setSpot({ x: px * 100, y: py * 100, active: true });
  }

  function onLeave() {
    mx.set(0);
    my.set(0);
    setSpot((s) => ({ ...s, active: false }));
  }

  return (
    <motion.div
      ref={ref}
      onMouseMove={onMove}
      onMouseLeave={onLeave}
      onClick={onClick}
      role={asButton ? "button" : undefined}
      tabIndex={asButton ? 0 : undefined}
      style={{
        transformPerspective: 1000,
        rotateX: rx,
        rotateY: ry,
      }}
      whileTap={asButton ? { scale: 0.97 } : undefined}
      transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
      className={`relative overflow-hidden hud-glass rounded-xl ${
        asButton ? "cursor-pointer hover:border-t-[#F97316]/60" : ""
      } ${className}`}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 transition-opacity duration-200"
        style={{
          opacity: spot.active ? 1 : 0,
          background: `radial-gradient(240px circle at ${spot.x}% ${spot.y}%, rgba(249, 115, 22, 0.14), transparent 70%)`,
        }}
      />
      <div className="relative z-10">{children}</div>
    </motion.div>
  );
}
