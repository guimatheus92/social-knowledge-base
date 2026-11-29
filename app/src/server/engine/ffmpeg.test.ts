import { delimiter } from "node:path";
import { describe, expect, it } from "vitest";
import { prependPath } from "@/server/engine/ffmpeg";

describe("prependPath", () => {
  it("reuses the existing key on Windows-style env (Path), never adds a second PATH", () => {
    // {...process.env} on Windows yields "Path"; a duplicate "PATH" with only
    // ffmpeg in it shadowed python → `spawn python ENOENT`.
    const env = prependPath({ Path: "C:\\py" }, ["C:\\ff"]);
    expect(Object.keys(env).filter((k) => k.toUpperCase() === "PATH")).toEqual(["Path"]);
    expect(env.Path).toBe(["C:\\ff", "C:\\py"].join(delimiter));
  });

  it("uses PATH when that's the key (Linux/Docker)", () => {
    expect(prependPath({ PATH: "/usr/bin" }, ["/ff"]).PATH).toBe(["/ff", "/usr/bin"].join(delimiter));
  });
});
