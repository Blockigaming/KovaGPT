import { evaluateInteractiveCalculation, type VisualProgramBlock } from "@/lib/interactive-ui.mjs";

type Point = [number, number];
type Paint = { index: number; label: string; color?: string; palette: 0 | 1 } & (
  | { kind: "circle"; x: number; y: number; r: number }
  | { kind: "rectangle"; x: number; y: number; width: number; height: number }
  | { kind: "lines"; paths: Point[][] }
);

export function drawCommands(block: VisualProgramBlock, values: Record<string, number>): Paint[] {
  const coordinate = (expression: (string | number)[], vars = values) => {
    const result = evaluateInteractiveCalculation(expression, vars);
    return result !== null && Math.abs(result) <= 100_000 ? result : null;
  };
  const commands: Paint[] = [];
  for (const [index, mark] of block.marks.entries()) {
    if (mark.when && !evaluateInteractiveCalculation(mark.when, values)) continue;
    const style = {
      index,
      color: mark.color,
      label: mark.label,
      palette: index % 2 ? (1 as const) : (0 as const),
    };
    if (mark.kind === "plot") {
      const paths: Point[][] = [];
      let path: Point[] = [];
      for (let step = 0; step <= 80; step++) {
        const point = { ...values, sample: step / 80 };
        const x = coordinate(mark.x, point);
        const y = coordinate(mark.y, point);
        if (x === null || y === null) {
          if (path.length > 1) paths.push(path);
          path = [];
        } else path.push([x, y]);
      }
      if (path.length > 1) paths.push(path);
      commands.push({ kind: "lines", paths, ...style });
      continue;
    }
    const x = coordinate(mark.x);
    const y = coordinate(mark.y);
    if (x === null || y === null) continue;
    if (mark.kind === "circle") {
      const r = coordinate(mark.r);
      if (r !== null && r > 0) commands.push({ kind: "circle", x, y, r, ...style });
    } else if (mark.kind === "line") {
      const endX = coordinate(mark.endX);
      const endY = coordinate(mark.endY);
      if (endX !== null && endY !== null)
        commands.push({
          kind: "lines",
          paths: [
            [
              [x, y],
              [endX, endY],
            ],
          ],
          ...style,
        });
    } else {
      const width = coordinate(mark.width);
      const height = coordinate(mark.height);
      if (width !== null && width > 0 && height !== null && height > 0)
        commands.push({ kind: "rectangle", x, y, width, height, ...style });
    }
  }
  return commands;
}

const defaultColors = ["#3b82f6", "#f97316"] as const;

export function programColor(command: Paint, palette: readonly [string, string]) {
  return command.color ?? palette[command.palette];
}

export function programPalette(): [string, string] {
  const style = document.documentElement.style;
  const read = (token: string, fallback: string) => {
    const accent = style.getPropertyValue(token).trim();
    return /^#[0-9a-f]{6}$/i.test(accent) ? accent : fallback;
  };
  return [
    read("--kova-message-accent", defaultColors[0]),
    read("--kova-message-accent-secondary", defaultColors[1]),
  ];
}

export function canvasRenderer(canvas: HTMLCanvasElement) {
  const context = canvas.getContext("2d");
  if (!context) return null;
  return {
    clear: () => context.clearRect(0, 0, canvas.width, canvas.height),
    draw(commands: Paint[], palette: [string, string]) {
      context.clearRect(0, 0, canvas.width, canvas.height);
      context.lineWidth = 2;
      for (const command of commands) {
        context.fillStyle = context.strokeStyle = programColor(command, palette);
        if (command.kind === "circle") {
          context.beginPath();
          context.arc(command.x, command.y, command.r, 0, Math.PI * 2);
          context.fill();
        } else if (command.kind === "rectangle") {
          context.fillRect(command.x, command.y, command.width, command.height);
        } else {
          context.beginPath();
          for (const path of command.paths) {
            context.moveTo(...path[0]);
            for (const point of path.slice(1)) context.lineTo(...point);
          }
          context.stroke();
        }
      }
    },
  };
}

export function webglRenderer(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext("webgl", { antialias: true, preserveDrawingBuffer: true });
  if (!gl) return null;
  const makeShader = (type: number, source: string) => {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader;
    gl.deleteShader(shader);
    return null;
  };
  // Both shaders are application-owned constants. The response supplies only numeric coordinates.
  const vertex = makeShader(
    gl.VERTEX_SHADER,
    `
    attribute vec2 point;
    uniform vec2 dimensions;
    void main() {
      vec2 clip = point / dimensions * 2.0 - 1.0;
      gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
    }
  `,
  );
  const fragment = makeShader(
    gl.FRAGMENT_SHADER,
    `
    precision mediump float;
    uniform vec3 ink;
    void main() { gl_FragColor = vec4(ink, 1.0); }
  `,
  );
  const program = gl.createProgram();
  const buffer = gl.createBuffer();
  const clear = () => {
    gl.deleteProgram(program);
    gl.deleteBuffer(buffer);
  };
  if (vertex && fragment && program) {
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
  }
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);
  if (!program || !buffer || !gl.getProgramParameter(program, gl.LINK_STATUS)) {
    clear();
    return null;
  }
  const position = gl.getAttribLocation(program, "point");
  const dimensions = gl.getUniformLocation(program, "dimensions");
  const ink = gl.getUniformLocation(program, "ink");

  return {
    clear,
    draw(commands: Paint[], palette: [string, string]) {
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(program);
      gl.uniform2f(dimensions, canvas.width, canvas.height);
      gl.enableVertexAttribArray(position);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
      const draw = (points: Point[], mode: number) => {
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(points.flat()), gl.STREAM_DRAW);
        gl.drawArrays(mode, 0, points.length);
      };
      for (const command of commands) {
        const hex = programColor(command, palette);
        const rgb = [1, 3, 5].map((index) => parseInt(hex.slice(index, index + 2), 16) / 255);
        gl.uniform3fv(ink, rgb);
        if (command.kind === "circle") {
          const { x, y, r } = command;
          const ring = Array.from({ length: 41 }, (_, step): Point => {
            const angle = (step / 40) * 2 * Math.PI;
            return [x + r * Math.cos(angle), y + r * Math.sin(angle)];
          });
          draw([[x, y], ...ring], gl.TRIANGLE_FAN);
        } else if (command.kind === "rectangle") {
          const { x, y, width, height } = command;
          draw(
            [
              [x, y],
              [x + width, y],
              [x + width, y + height],
              [x, y + height],
            ],
            gl.TRIANGLE_FAN,
          );
        } else {
          for (const path of command.paths) draw(path, gl.LINE_STRIP);
        }
      }
    },
  };
}
