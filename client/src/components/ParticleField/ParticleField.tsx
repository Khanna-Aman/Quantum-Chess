/**
 * ParticleField - Subtle ambient quantum field points.
 * Uses lazy state initialization to avoid synchronous setState inside useEffect.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import './ParticleField.css';

interface Particle {
  id: number;
  x: number;
  y: number;
  baseX: number;
  baseY: number;
  size: number;
  color: string;
  animDuration: number;
  animDelay: number;
}

interface ParticleFieldProps {
  particleCount?: number;
}

const PARTICLE_COLORS = ['#14b8a6', '#8b5cf6', '#0ea5e9', '#a78bfa'];

function createInitialParticles(count: number): Particle[] {
  const items: Particle[] = [];
  for (let i = 0; i < count; i++) {
    const x = Math.random() * 100;
    const y = Math.random() * 100;
    items.push({
      id: i,
      x,
      y,
      baseX: x,
      baseY: y,
      size: Math.random() * 3 + 2,
      color: PARTICLE_COLORS[i % PARTICLE_COLORS.length]!,
      animDuration: 2.5 + Math.random() * 2,
      animDelay: Math.random() * 2,
    });
  }
  return items;
}

export function ParticleField({ particleCount = 22 }: ParticleFieldProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [particles, setParticles] = useState<Particle[]>(() =>
    createInitialParticles(particleCount)
  );
  const mousePosRef = useRef({ x: -1000, y: -1000 });
  const animationRef = useRef<number | undefined>(undefined);

  const handleMouseMove = useCallback((e: React.MouseEvent) => {
    if (!containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    mousePosRef.current = {
      x: ((e.clientX - rect.left) / rect.width) * 100,
      y: ((e.clientY - rect.top) / rect.height) * 100,
    };
  }, []);

  const handleMouseLeave = useCallback(() => {
    mousePosRef.current = { x: -1000, y: -1000 };
  }, []);

  useEffect(() => {
    const animate = () => {
      const mousePos = mousePosRef.current;
      setParticles(prev =>
        prev.map(particle => {
          const dx = mousePos.x - particle.baseX;
          const dy = mousePos.y - particle.baseY;
          const distance = Math.sqrt(dx * dx + dy * dy);
          const maxDistance = 24;

          if (distance < maxDistance && mousePos.x >= 0) {
            const force = (maxDistance - distance) / maxDistance;
            const angle = Math.atan2(dy, dx);
            const pushX = particle.baseX - Math.cos(angle) * force * 7;
            const pushY = particle.baseY - Math.sin(angle) * force * 7;
            return {
              ...particle,
              x: particle.x + (pushX - particle.x) * 0.14,
              y: particle.y + (pushY - particle.y) * 0.14,
            };
          }

          return {
            ...particle,
            x: particle.x + (particle.baseX - particle.x) * 0.08,
            y: particle.y + (particle.baseY - particle.y) * 0.08,
          };
        })
      );

      animationRef.current = requestAnimationFrame(animate);
    };

    animationRef.current = requestAnimationFrame(animate);
    return () => {
      if (animationRef.current) {
        cancelAnimationFrame(animationRef.current);
      }
    };
  }, []);

  return (
    <div
      ref={containerRef}
      className="particle-field"
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      aria-hidden="true"
    >
      {particles.map(particle => (
        <motion.div
          key={particle.id}
          className="field-particle"
          style={{
            left: `${particle.x}%`,
            top: `${particle.y}%`,
            width: particle.size,
            height: particle.size,
            backgroundColor: particle.color,
            boxShadow: `0 0 ${particle.size * 2}px ${particle.color}`,
          }}
          animate={{
            scale: [1, 1.15, 1],
            opacity: [0.22, 0.42, 0.22],
          }}
          transition={{
            duration: particle.animDuration,
            repeat: Infinity,
            ease: 'easeInOut',
            delay: particle.animDelay,
          }}
        />
      ))}
    </div>
  );
}
