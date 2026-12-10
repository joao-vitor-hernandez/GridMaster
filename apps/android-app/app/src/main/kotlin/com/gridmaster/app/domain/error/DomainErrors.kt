package com.gridmaster.app.domain.error

sealed class DomainError(message: String) : RuntimeException(message) {
    abstract val code: String
}

class InvalidBoardError(message: String) : DomainError(message) {
    override val code: String = "INVALID_BOARD_GEOMETRY_OR_GIVENS"
}

class UnsolvableBoardError(message: String) : DomainError(message) {
    override val code: String = "UNSOLVABLE_PUZZLE_BOARD"
}

class InvalidSolutionDomainError(message: String) : DomainError(message) {
    override val code: String = "SOLUTION_INVARIANT_VIOLATION"
}
