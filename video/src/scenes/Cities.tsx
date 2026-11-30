import React from "react";
import { useCurrentFrame } from "remotion";
import { CITY_FARES } from "../../../src/core/city-fares";
import { Card, Num, SceneHeader, SceneShift } from "../components/Bits";
import { Cursor } from "../components/Cursor";
import { DemoShot, photo } from "../components/DemoShot";
import demo from "../demo-shots.json";
import { easeInOut, lerp, tween } from "../lib/anim";
import { C, F } from "../theme";
import { CITIES, SCENES } from "../timeline";

const chart = { x: 766, y: 165, width: 1058 };
const images = (["city-start", "city-preset", "city-filter"] as const).map(
  (name) => photo(name, 20, 76, chart.width - 40),
);
const featured = CITY_FARES.filter(
  (city) => city.key === "shf" || city.key === "bj",
);

export const Cities: React.FC = () => {
  const frame = useCurrentFrame();
  const preset = frame >= CITIES.preset;
  const filtered = frame >= CITIES.legend;
  const km = preset ? demo.presetKm : demo.initialKm;
  const shot = images[filtered ? 2 : preset ? 1 : 0];
  const [first, second] = images.map((image) => image.target!);
  const approach = tween(frame, CITIES.preset - 24, 21, easeInOut);
  const move = tween(frame, CITIES.legend - 27, 24, easeInOut);
  const lastClick = filtered ? CITIES.legend : CITIES.preset;
  const enter = tween(frame, 0, 16);

  return (
    <SceneShift
      enter={enter}
      exit={tween(frame, SCENES.cities.duration - 8, 10, easeInOut)}
    >
      <SceneHeader
        index="05"
        label="城市对比"
        title={
          <>
            同样的乘距，
            <br />
            票价差多少？
          </>
        }
        progress={enter}
        titleProgress={tween(frame, 6, 16)}
      />
      <div
        style={{
          position: "absolute",
          left: 96,
          top: 425,
          width: 590,
          fontFamily: F.zh,
          color: C.ink,
        }}
      >
        <div
          style={{
            display: "flex",
            gap: 18,
            alignItems: "baseline",
            color: C.redDeep,
          }}
        >
          <Num size={115}>{km}</Num>
          <strong style={{ fontSize: 43 }}>公里</strong>
          <span style={{ fontSize: 27, color: C.muted }}>单程原价</span>
        </div>
        {featured.map((city) => (
          <div
            key={city.key}
            style={{
              height: 103,
              display: "flex",
              alignItems: "center",
              gap: 17,
              borderBottom: `2px solid ${C.hair}`,
            }}
          >
            <span
              style={{
                width: 15,
                height: 15,
                borderRadius: 8,
                background: city.color,
              }}
            />
            <span style={{ flex: 1, fontSize: 36, fontWeight: 600 }}>
              {city.name}
            </span>
            <Num size={63}>{city.fn(km)}</Num>
            <span style={{ fontSize: 30 }}>元</span>
          </div>
        ))}
        <div
          style={{
            marginTop: 36,
            fontSize: 29,
            lineHeight: 1.55,
            color: C.inkSoft,
          }}
        >
          选同一段里程，看各地怎么计价。
          <br />
          点图例，留下想看的曲线。
        </div>
      </div>
      <Card
        x={chart.x}
        y={chart.y}
        w={chart.width}
        h={Math.ceil(images[0].height) + 150}
        progress={tween(frame, 3, 16)}
      >
        <div
          style={{
            position: "absolute",
            inset: "0 26px auto",
            height: 65,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            fontFamily: F.zh,
            fontSize: 25,
            fontWeight: 600,
            color: C.ink,
          }}
        >
          <span>城市对比 / 票价曲线</span>
          <span style={{ color: C.muted, fontSize: 22 }}>网页实拍</span>
        </div>
        <DemoShot shot={shot} radius={12} />
        <div
          style={{
            position: "absolute",
            left: 28,
            bottom: 20,
            fontFamily: F.zh,
            fontSize: 25,
            color: C.inkSoft,
          }}
        >
          {filtered
            ? "已隐藏上海老方案 · 再点即可恢复"
            : preset
              ? `已选 ${km} 公里 · 票价和曲线同步更新`
              : `当前 ${km} 公里 · 点一个常用乘距`}
        </div>
        <Cursor
          x={lerp(lerp(first.x + 105, first.x, approach), second.x, move)}
          y={lerp(lerp(first.y + 72, first.y, approach), second.y, move)}
          opacity={
            tween(frame, CITIES.preset - 30, 10) *
            (1 - tween(frame, CITIES.legend + 12, 12))
          }
          ripple={tween(frame, lastClick, 15)}
          press={frame >= lastClick && frame < lastClick + 5 ? 1 : 0}
        />
      </Card>
    </SceneShift>
  );
};
