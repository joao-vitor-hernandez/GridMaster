/**
 * Domain Layer — Strongly Typed Domain Errors
 */

export abstract class DomainError extends Error {
  public abstract readonly code: string;

  protected constructor(message: string) {
    super(message);
    this.name = new.target.name;
  }
}

export class InvalidBoardError extends DomainError {
  public readonly code = 'INVALID_BOARD_GEOMETRY_OR_GIVENS';

  public constructor(message: string) {
    super(message);
  }
}

export class UnsolvableBoardError extends DomainError {
  public readonly code = 'UNSOLVABLE_PUZZLE_BOARD';

  public constructor(message: string) {
    super(message);
  }
}

export class InvalidSolutionDomainError extends DomainError {
  public readonly code = 'SOLUTION_INVARIANT_VIOLATION';

  public constructor(message: string) {
    super(message);
  }
}
