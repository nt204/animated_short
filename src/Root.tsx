import React from "react";
import { Composition } from "remotion";
import { BridgeShort, BRIDGE_FRAMES } from "./videos/bridge/Bridge";
import { U1206Short, U1206_FRAMES } from "./videos/u1206/U1206";

export const RemotionRoot: React.FC = () => {
  return (
    <>
      <Composition
        id="U1206Short"
        component={U1206Short}
        durationInFrames={U1206_FRAMES}
        fps={30}
        width={1080}
        height={1920}
      />
    </>
  );
};
