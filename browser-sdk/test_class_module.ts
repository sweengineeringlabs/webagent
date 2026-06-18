// Module used by test_class_import.ts to verify that exported classes from
// imported modules compile with correct ClassName_method naming and this param.

export class StringUtil {
  prefix: string;

  constructor(prefix: string) {
    this.prefix = prefix;
  }

  prepend(s: string): string {
    return this.prefix + s;
  }

  static wrap(s: string): string {
    return "[" + s + "]";
  }
}

export class Counter {
  value: number;

  constructor(start: number) {
    this.value = start;
  }

  increment(): number {
    this.value = this.value + 1;
    return this.value;
  }

  get(): number {
    return this.value;
  }
}
