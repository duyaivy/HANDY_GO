import { AppException, isWholeVndAmount } from '@app/common';
import { HttpStatus } from '@nestjs/common';
import {
  ORDER_ERROR_CODES,
  ORDER_ERROR_MESSAGES,
} from '../constants/order-errors.js';

export function assertProposalMinimum(
  amount: number,
  minimum: number,
): void {
  assertProposalAmount(amount);
  if (amount < minimum) {
    throw new AppException(
      HttpStatus.BAD_REQUEST,
      ORDER_ERROR_CODES.PROPOSAL_PRICE_BELOW_MINIMUM,
      ORDER_ERROR_MESSAGES.PROPOSAL_PRICE_BELOW_MINIMUM,
      { data: { minimumAllowedPrice: minimum } },
    );
  }
}

export function assertProposalAmount(amount: number): void {
  if (!isWholeVndAmount(amount)) {
    throw new AppException(
      HttpStatus.BAD_REQUEST,
      ORDER_ERROR_CODES.INVALID_STATE_TRANSITION,
      'agreedPrice must be a positive number greater than 0 in whole VND and within the supported range',
    );
  }
}
