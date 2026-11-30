import React from "react";
import { Img, staticFile } from "remotion";
import demo from "../demo-shots.json";
import { lerp, tween } from "../lib/anim";

export type ShotName = keyof typeof demo.shots;
export type Point = { x: number; y: number };
/** Capture pixels cut off each edge, e.g. a modal backdrop or a stray border. */
export type Trim = {
  top?: number;
  right?: number;
  bottom?: number;
  left?: number;
};

/** Places a capture so that its visible part is `width` wide at (x, y). */
export const photo = (
  name: ShotName,
  x: number,
  y: number,
  width: number,
  trim: Trim = {},
) => {
  const asset = demo.shots[name];
  const cut = { top: 0, right: 0, bottom: 0, left: 0, ...trim };
  const scale = width / (asset.width - cut.left - cut.right);
  const height = (asset.height - cut.top - cut.bottom) * scale;
  const target =
    "target" in asset
      ? {
          x: x + (asset.target.x * asset.width - cut.left) * scale,
          y: y + (asset.target.y * asset.height - cut.top) * scale,
        }
      : undefined;
  return { name, x, y, width, height, scale, cut, target };
};

export const DemoShot: React.FC<{
  shot: ReturnType<typeof photo>;
  radius?: number;
  /** Border drawn over the edge, for captures whose own edge was trimmed. */
  border?: string;
  shadow?: string;
}> = ({ shot, radius = 0, border, shadow }) => (
  <div
    style={{
      position: "absolute",
      left: shot.x,
      top: shot.y,
      width: shot.width,
      height: shot.height,
      overflow: "hidden",
      borderRadius: radius,
      boxShadow: shadow,
    }}
  >
    <Img
      src={staticFile(`shots/demo/${shot.name}.png`)}
      style={{
        position: "absolute",
        display: "block",
        left: -shot.cut.left * shot.scale,
        top: -shot.cut.top * shot.scale,
        width: demo.shots[shot.name].width * shot.scale,
      }}
    />
    {border && (
      <div
        style={{
          position: "absolute",
          inset: 0,
          border,
          borderRadius: radius,
          boxSizing: "border-box",
        }}
      />
    )}
  </div>
);

export const TouchCue: React.FC<{
  frame: number;
  at: number;
  point: Point;
}> = ({ frame, at, point }) => {
  const enter = tween(frame, at - 14, 12);
  const release = tween(frame, at, 13);
  if (!enter || release === 1) return null;
  return (
    <div
      style={{
        position: "absolute",
        left: point.x,
        top: point.y,
        pointerEvents: "none",
        opacity: enter * (1 - release),
      }}
    >
      <div
        style={{
          position: "absolute",
          left: -22,
          top: -22,
          width: 44,
          height: 44,
          boxSizing: "border-box",
          border: "4px solid white",
          borderRadius: "50%",
          background: "rgba(229,50,43,0.46)",
          boxShadow: "0 1px 9px #48151480",
          translate: `${lerp(20, 0, enter)}px ${lerp(24, 0, enter)}px`,
          scale: frame < at ? 1 : 0.78,
        }}
      />
      {frame >= at && (
        <div
          style={{
            position: "absolute",
            left: -32,
            top: -32,
            width: 64,
            height: 64,
            border: "3px solid #FF695D",
            boxSizing: "border-box",
            borderRadius: "50%",
            scale: 0.6 + release,
          }}
        />
      )}
    </div>
  );
};
