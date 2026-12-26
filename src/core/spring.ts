/**
 * Lightweight, zero-dependency Interruptible Spring Physics (inspired by fursonek/smooth `crates/motion`).
 * Preserves momentum/velocity when targets reverse mid-flight and settles cleanly to 0% idle CPU.
 */
export interface SpringConfig {
  stiffness: number;
  damping: number;
  precision?: number;
}

export const SPRING_SNAPPY: SpringConfig = { stiffness: 420, damping: 28, precision: 0.001 };
export const SPRING_GENTLE: SpringConfig = { stiffness: 260, damping: 24, precision: 0.001 };

export class SpringValue {
  public value: number;
  public velocity = 0;
  public target: number;

  constructor(initial: number) {
    this.value = initial;
    this.target = initial;
  }

  public snap(v: number): void {
    this.value = v;
    this.target = v;
    this.velocity = 0;
  }

  /**
   * Advances spring by `dtSec` (clamped to 32ms for tab-switch stability).
   * Returns `true` if still moving, `false` if settled at `target`.
   */
  public step(dtSec: number, cfg: SpringConfig = SPRING_SNAPPY): boolean {
    const dt = Math.min(0.032, Math.max(0.001, dtSec));
    const eps = cfg.precision ?? 0.001;
    const disp = this.value - this.target;
    if (Math.abs(disp) < eps && Math.abs(this.velocity) < eps * 10) {
      this.value = this.target;
      this.velocity = 0;
      return false;
    }
    // Two sub-steps keep stiff springs unconditionally stable even on 60Hz monitors
    const subDt = dt * 0.5;
    for (let i = 0; i < 2; i++) {
      const f = -cfg.stiffness * (this.value - this.target) - cfg.damping * this.velocity;
      this.velocity += f * subDt;
      this.value += this.velocity * subDt;
    }
    if (Math.abs(this.value - this.target) < eps && Math.abs(this.velocity) < eps * 10) {
      this.value = this.target;
      this.velocity = 0;
      return false;
    }
    return true;
  }
}
