// A ground brush for trying the worked ground before the machines that will do it exist. Only with ?dev in the
// address. On foot, 4 m ahead of the operator: hold 1 to dig (the soil goes into a stock), 2 to dump the stock, 3 to
// roll it hard, 4 to lay gravel, 5 to lay asphalt; [ and ] change the brush size.
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { held, onKey } from './input';
import { Mat, baseH } from './ground/base';
import { MATS, compact, cut, fill, heightAt, pave, surfaceAt } from './ground/edits';
import { groundH } from './physics';
import { player, useWorld } from './state';

export const DEV = typeof location !== 'undefined' && new URLSearchParams(location.search).has('dev');
// headless checks read the ground through this
if (DEV) Object.assign(globalThis, { __ground: { heightAt, surfaceAt, baseH } });

export function DevBrush() {
  const ring = useRef<THREE.Mesh>(null);
  const st = useRef({ r: 1.6, stock: 0, cooldown: 0 });
  const hud = useMemo(() => {
    const d = document.createElement('div');
    Object.assign(d.style, {
      position: 'fixed',
      left: '12px',
      bottom: '120px',
      padding: '8px 10px',
      background: 'rgba(16,18,20,0.82)',
      color: '#f0f0ea',
      font: '12px/1.45 "IBM Plex Mono", monospace',
      borderRadius: '6px',
      zIndex: '50',
      pointerEvents: 'none',
      whiteSpace: 'pre',
    });
    return d;
  }, []);
  useEffect(() => {
    document.body.appendChild(hud);
    onKey('[', () => (st.current.r = Math.max(0.6, st.current.r - 0.4)));
    onKey(']', () => (st.current.r = Math.min(6, st.current.r + 0.4)));
    return () => hud.remove();
  }, [hud]);
  useFrame((_, dt) => {
    const s = st.current;
    const walking = useWorld.getState().mode === 'walk';
    const x = player.x + Math.sin(player.yaw) * 4;
    const z = player.z + Math.cos(player.yaw) * 4;
    const y = groundH(x, z);
    ring.current!.visible = walking;
    ring.current!.position.set(x, y + 0.08, z);
    ring.current!.scale.setScalar(s.r);
    if (walking) {
      // about 1.5 m³ a second at the default size
      const rate = dt * s.r * s.r;
      if (held.has('1')) s.stock += cut(x, z, s.r, rate * 0.6).vol;
      if (held.has('2') && s.stock > 0) s.stock -= fill(x, z, s.r, Math.min(s.stock, rate * 1.2), Mat.Loose);
      if (held.has('3')) compact(x, z, s.r, dt * 0.8);
      s.cooldown -= dt;
      if ((held.has('4') || held.has('5')) && s.cooldown <= 0) {
        pave(x, z, s.r, held.has('4') ? Mat.Gravel : Mat.Asphalt, held.has('4') ? 0.08 : 0.05);
        s.cooldown = 0.35;
      }
    }
    const g = surfaceAt(x, z);
    hud.textContent =
      `ALAT TANAH (dev)  kuas ${s.r.toFixed(1)} m  [ ]\n` +
      `1 gali  2 timbun  3 padatkan  4 kerikil  5 aspal\n` +
      `stok tanah  ${s.stock.toFixed(2)} m³\n` +
      `permukaan   ${MATS[g.mat].name}, padat ${(g.comp * 100).toFixed(0)} %, basah ${(g.wet * 100).toFixed(0)} %\n` +
      `tinggi      ${y.toFixed(2)} m`;
  });
  return (
    <mesh ref={ring} rotation={[-Math.PI / 2, 0, 0]}>
      <ringGeometry args={[0.94, 1, 48]} />
      <meshBasicMaterial color="#ffd23a" transparent opacity={0.85} depthTest={false} />
    </mesh>
  );
}
