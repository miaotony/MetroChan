import React from "react";
import { AbsoluteFill, Img, staticFile, useCurrentFrame } from "remotion";
import { Rise, SceneHeader } from "../components/Bits";
import { Chrome } from "../components/Chrome";
import {
  DemoShot,
  photo,
  TouchCue,
  type ShotName,
  type Trim,
} from "../components/DemoShot";
import demo from "../demo-shots.json";
import { easeInOut, tween } from "../lib/anim";
import { C, F } from "../theme";
import { PWA, SCENES } from "../timeline";

const PANEL = { x: 865, y: 155, width: 958, height: 833 };
const STAGE_H = 560;
const mint = "#9DE7C5";
const coral = "#FF8178";
const center = PANEL.width / 2;
/** One look for every card on the stage, drawn or captured. */
const SHEET_LOOK = {
  background: "white",
  border: `2px solid ${C.hair}`,
  borderRadius: 30,
  boxShadow: "0 22px 42px -26px #473D3950",
  boxSizing: "border-box",
} as const;
const centered = (name: ShotName, width: number, top?: number, trim?: Trim) => {
  const { height } = photo(name, 0, 0, width, trim);
  const x = (PANEL.width - width) / 2;
  return photo(name, x, top ?? (STAGE_H - height) / 2, width, trim);
};

/**
 * Plain white captures sit in a card with a header, so the page content
 * keeps the same margin it has on the site instead of touching the edge.
 */
const SHEET = { width: 700, pad: 34, head: 86 };
const inner = SHEET.pad + 2;
const sheet = (name: ShotName, top: number | "center", trim?: Trim) => {
  const width = SHEET.width - inner * 2;
  const { height } = photo(name, 0, 0, width, trim);
  const box = height + SHEET.head + inner * 2;
  const y = top === "center" ? (STAGE_H - box) / 2 : top;
  const x = (PANEL.width - SHEET.width) / 2;
  return {
    box: { x, y, height: box },
    shot: photo(name, x + inner, y + inner + SHEET.head, width, trim),
  };
};

/* the footer captures carry two rows of page background above the card */
const footer = centered("pwa-footer", 607, 24, { top: 2 });
const guide = centered("pwa-guide", 607, 24, { top: 2, bottom: 2 });
/* trims leave the same few pixels of white above and below every capture */
const presets = sheet("pwa-presets", 34);
const journeySheet = sheet("pwa-journey", 34, { top: 10, bottom: 10 });
/* also drops the empty band above the fare and the rule under it */
const restoredSheet = sheet("pwa-restored", "center", { top: 48, bottom: 40 });
/* the dialog capture has the dimmed backdrop in its corners: cut it and the border */
const update = centered("pwa-update", 540, undefined, {
  top: 3,
  right: 3,
  bottom: 3,
  left: 3,
});
const home = { x: center, y: 238 };
const addHome = { x: center - 123, y: 310 };
const confirm = { x: center + 197, y: 180 };
const journey = demo.offline;
const taps = [
  [PWA.install, footer.target!],
  [PWA.addHome, addHome],
  [PWA.confirm, confirm],
  [PWA.launch, home],
  [PWA.query, presets.shot.target!],
  [PWA.apply, update.target!],
] as const;

const states = [
  {
    at: 0,
    key: "footer",
    source: "在线版 · 页脚实拍",
    title: "在页脚点「添加到桌面」",
    sub: "Chrome / Edge：确认安装提示，或从浏览器菜单安装。",
  },
  {
    at: PWA.install + 5,
    key: "guide",
    source: "在线版 · 安装指引",
    title: "iPhone 用 Safari 打开",
    sub: "分享 → 添加到主屏幕 → 添加",
  },
  {
    at: PWA.menu,
    key: "menu",
    source: "iPhone · 系统操作示意",
    title: "分享 → 添加到主屏幕 → 添加",
    sub: "若看到「作为网页 App 打开」，保持开启。",
  },
  {
    at: PWA.addHome + 5,
    key: "confirm",
    source: "iPhone · 系统操作示意",
    title: "分享 → 添加到主屏幕 → 添加",
    sub: "若看到「作为网页 App 打开」，保持开启。",
  },
  {
    at: PWA.confirm + 5,
    key: "home",
    source: "主屏幕 · 启动示意",
    title: "点新图标，先联网打开一次",
    sub: "不用去应用商店，也不用再找网址。",
  },
  {
    at: PWA.launch + 5,
    key: "boot",
    source: "首次联网 · 准备离线数据",
    title: "等页脚给出就绪提示",
    sub: "票价、路线和地图都准备好，再断网。",
  },
  {
    at: PWA.ready,
    key: "ready",
    source: "在线版 · 页脚状态实拍",
    title: "等页脚给出就绪提示",
    sub: "票价、路线和地图都准备好，再断网。",
  },
  {
    at: PWA.offline,
    key: "presets",
    source: "已断网 · 重开实拍",
    title: "断网重开，换一条没查过的路线",
    sub: "这里点一个快捷站对，和联网时一样查。",
  },
  {
    at: PWA.query + 5,
    key: "route",
    source: "已断网 · 查询结果实拍",
    title: "没有网络，也能看到换乘路线",
    sub: "只要缓存仍在，不限于之前查过的站对。",
  },
  {
    at: PWA.update,
    key: "update",
    source: "重新联网 · 更新弹窗实拍",
    title: "新版本已就绪，再点「立即更新」",
    sub: "也可以选「稍后」，不打断当前查询。",
  },
  {
    at: PWA.apply + 5,
    key: "restored",
    source: "更新完成 · 查询结果实拍",
    title: "更新回来，还是刚才那一趟",
    sub: "起终点不变，每月乘车次数也保留。",
  },
] as const;

type Phase = (typeof states)[number]["key"];
const icon = staticFile("shots/demo/pwa-icon.png");
const labelStyle = {
  fontSize: 25,
  color: C.muted,
  letterSpacing: "0.04em",
  fontWeight: 600,
} as const;

const ShotSheet: React.FC<{
  layout: ReturnType<typeof sheet>;
  title: string;
  aside: React.ReactNode;
}> = ({ layout, title, aside }) => (
  <>
    <div
      style={{
        ...SHEET_LOOK,
        position: "absolute",
        left: layout.box.x,
        top: layout.box.y,
        width: SHEET.width,
        height: layout.box.height,
        padding: `${SHEET.pad}px ${SHEET.pad}px 0`,
        color: C.ink,
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          boxSizing: "border-box",
          height: SHEET.head - 16,
          borderBottom: `2px solid ${C.hair}`,
          paddingBottom: 22,
        }}
      >
        <strong style={{ fontSize: 35 }}>{title}</strong>
        {aside}
      </div>
    </div>
    <DemoShot shot={layout.shot} />
  </>
);

const Pill: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <span
    style={{
      display: "flex",
      alignItems: "center",
      gap: 10,
      padding: "7px 18px",
      borderRadius: 22,
      background: C.paper,
      color: C.muted,
      fontSize: 24,
      fontWeight: 600,
    }}
  >
    <span
      style={{ width: 10, height: 10, borderRadius: 5, background: "#B5AC9D" }}
    />
    {children}
  </span>
);

const ShareSheet: React.FC<{ confirming: boolean }> = ({ confirming }) => (
  <div
    style={{
      ...SHEET_LOOK,
      position: "absolute",
      left: center - 295,
      top: 112,
      width: 590,
      padding: "30px 36px",
      color: C.ink,
    }}
  >
    {confirming ? (
      <>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            height: 72,
          }}
        >
          <strong style={{ fontSize: 35 }}>添加到主屏幕</strong>
          <span
            style={{
              padding: "8px 22px",
              borderRadius: 24,
              background: "#E7F1FB",
              fontSize: 31,
              color: "#1764A3",
              fontWeight: 600,
            }}
          >
            添加
          </span>
        </div>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 24,
            marginTop: 27,
            padding: "23px 2px",
            borderTop: `2px solid ${C.hair}`,
            fontWeight: 600,
            fontSize: 35,
          }}
        >
          <Img src={icon} style={{ width: 80, borderRadius: 17 }} />
          魔都地铁酱
        </div>
      </>
    ) : (
      <>
        <div
          style={{ display: "flex", alignItems: "center", gap: 21, height: 87 }}
        >
          <svg
            viewBox="0 0 32 36"
            width="48"
            height="54"
            fill="none"
            stroke="#1764A3"
            strokeWidth="2.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M10 12H5v20h22V12h-5 M16 22V3m-6 6 6-6 6 6" />
          </svg>
          <strong style={{ fontSize: 40 }}>分享</strong>
          <span style={{ ...labelStyle, marginLeft: "auto" }}>Safari</span>
        </div>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            height: 93,
            marginTop: 32,
            borderTop: `2px solid ${C.hair}`,
            fontSize: 34,
            fontWeight: 600,
          }}
        >
          添加到主屏幕<span style={{ fontSize: 40, color: "#1764A3" }}>⊞</span>
        </div>
      </>
    )}
  </div>
);

const AppStage: React.FC<{ phase: Phase; frame: number }> = ({
  phase,
  frame,
}) => {
  const ready = phase === "ready";
  return (
    <div
      style={{
        position: "relative",
        height: STAGE_H,
        overflow: "hidden",
        background:
          "radial-gradient(ellipse at 50% 30%, #FFFDF9 20%, #F0EBE1 100%)",
      }}
    >
      {phase === "footer" && (
        <DemoShot shot={footer} radius={24 * footer.scale} />
      )}
      {phase === "guide" && <DemoShot shot={guide} radius={24 * guide.scale} />}
      {(phase === "menu" || phase === "confirm") && (
        <ShareSheet confirming={phase === "confirm"} />
      )}
      {phase === "home" && (
        <div
          style={{
            position: "absolute",
            inset: 0,
            background:
              "radial-gradient(ellipse at 65% 10%, #38505E, #172D35 72%)",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            gap: 20,
          }}
        >
          <Img
            src={icon}
            style={{
              width: 152,
              borderRadius: 35,
              boxShadow: "0 15px 36px #09141860",
              scale: 0.85 + 0.15 * tween(frame, PWA.confirm + 5, 10),
            }}
          />
          <strong style={{ fontSize: 35, color: "white" }}>魔都地铁酱</strong>
        </div>
      )}
      {(phase === "boot" || ready) && (
        <div
          style={{
            ...SHEET_LOOK,
            position: "absolute",
            left: (PANEL.width - SHEET.width) / 2,
            top: 110,
            width: SHEET.width,
            height: STAGE_H - 220,
            display: "flex",
            flexDirection: "column",
            justifyContent: "center",
            alignItems: "center",
            gap: 28,
          }}
        >
          <div
            style={{
              width: 78,
              height: 78,
              borderRadius: 39,
              display: "grid",
              placeItems: "center",
              background: ready ? "#D9F1E5" : C.paperDeep,
              color: "#257452",
              fontSize: 48,
            }}
          >
            {ready ? "✓" : "···"}
          </div>
          {ready ? (
            <Img
              src={staticFile("shots/demo/pwa-ready.png")}
              alt={journey.ready}
              style={{
                width: 485,
                mixBlendMode: "multiply",
                filter: "grayscale(1) contrast(1.24)",
              }}
            />
          ) : (
            <strong style={{ fontSize: 37 }}>正在准备离线数据</strong>
          )}
          <span style={labelStyle}>
            {ready ? "现在可以断网重开" : "首次打开时请保持联网"}
          </span>
        </div>
      )}
      {phase === "presets" && (
        <ShotSheet
          layout={presets}
          title="选一趟新的行程"
          aside={<Pill>离线中</Pill>}
        />
      )}
      {(phase === "route" || phase === "restored") && (
        <ShotSheet
          layout={phase === "route" ? journeySheet : restoredSheet}
          title={journey.trip}
          aside={
            <span style={{ fontSize: 30, fontWeight: 600, color: C.redDeep }}>
              {phase === "route" ? `${journey.fare} 元` : journey.frequency}
            </span>
          }
        />
      )}
      {phase === "update" && (
        <DemoShot
          shot={update}
          radius={(34 - 3) * update.scale}
          border={`2px solid ${C.hair}`}
          shadow={SHEET_LOOK.boxShadow}
        />
      )}
      {taps.map(([at, point]) => (
        <TouchCue key={at} at={at} point={point} frame={frame} />
      ))}
    </div>
  );
};

const stops = [
  ["装到主屏幕", "Chrome / Edge 可用浏览器菜单安装。"],
  ["断网查新路线", "先联网准备好，再出发。"],
  ["更新接着查", "不用重新选站、重填次数。"],
];

export const Pwa: React.FC = () => {
  const frame = useCurrentFrame();
  const state = [...states].reverse().find((item) => frame >= item.at)!;
  const step = frame < PWA.offline ? 0 : frame < PWA.update ? 1 : 2;
  const enter = tween(frame, 0, 12, easeInOut);
  return (
    <AbsoluteFill
      style={{
        fontFamily: F.zh,
        background:
          "radial-gradient(ellipse at 83% 44%, #263235, #13181C 55%, #0C0E11 100%)",
        clipPath: `inset(0 0 ${(1 - enter) * 100}% 0)`,
      }}
    >
      <Chrome frame={SCENES.pwa.from + frame} dark={1} />
      <SceneHeader
        index="07"
        label="桌面离线 · PWA"
        title={
          <>
            没了信号，
            <br />
            <span style={{ color: mint }}>也能查。</span>
          </>
        }
        progress={enter}
        titleProgress={tween(frame, 4, 18)}
        dark={1}
      />
      <div style={{ position: "absolute", left: 99, top: 452, width: 672 }}>
        <Rise progress={tween(frame, 4, 17)}>
          {stops.map(([title, detail], index) => (
            <div
              key={title}
              style={{
                position: "relative",
                height: 147,
                display: "flex",
                gap: 25,
              }}
            >
              {index < 2 && (
                <div
                  style={{
                    position: "absolute",
                    left: 25,
                    top: 44,
                    bottom: -8,
                    width: 3,
                    background: index < step ? mint : "#3D464B",
                  }}
                />
              )}
              <span
                style={{
                  position: "relative",
                  width: 53,
                  height: 53,
                  borderRadius: "50%",
                  display: "grid",
                  placeItems: "center",
                  fontFamily: F.num,
                  fontSize: 29,
                  color: index <= step ? C.ink : "#B0BDC0",
                  background: index <= step ? mint : "#293136",
                }}
              >
                {String(index + 1).padStart(2, "0")}
              </span>
              <div>
                <strong
                  style={{
                    fontSize: 39,
                    color: index === step ? "white" : "#ADB9BC",
                  }}
                >
                  {title}
                </strong>
                <div style={{ marginTop: 7, fontSize: 27, color: "#AAB8BA" }}>
                  {detail}
                </div>
              </div>
            </div>
          ))}
        </Rise>
      </div>
      <div
        style={{
          position: "absolute",
          left: PANEL.x,
          top: PANEL.y,
          width: PANEL.width,
          height: PANEL.height,
          background: C.card,
          color: C.ink,
          borderRadius: 36,
          overflow: "hidden",
          boxShadow: "0 45px 75px -38px #000A",
        }}
      >
        <div
          style={{
            height: 73,
            padding: "0 34px",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            fontWeight: 600,
            fontSize: 26,
          }}
        >
          <span>{state.source}</span>
          <span
            style={{ fontSize: 21, color: C.muted, letterSpacing: "0.06em" }}
          >
            步骤 0{step + 1} / 03
          </span>
        </div>
        <AppStage frame={frame} phase={state.key} />
        <div style={{ padding: "27px 33px 0" }}>
          <strong style={{ fontSize: 37 }}>{state.title}</strong>
          <div style={{ marginTop: 12, fontSize: 26, color: C.inkSoft }}>
            {state.sub}
          </div>
        </div>
        <div
          style={{
            position: "absolute",
            bottom: 0,
            left: 0,
            height: 8,
            background: coral,
            width: `${100 * Math.min(1, frame / SCENES.pwa.duration)}%`,
          }}
        />
      </div>
    </AbsoluteFill>
  );
};
