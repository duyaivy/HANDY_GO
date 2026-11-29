import { AppException, isWholeVndAmount } from '@app/common';
import { HttpStatus } from '@nestjs/common';
import {
  ORDER_ERROR_CODES,
  ORDER_ERROR_MESSAGES,
} from '../constants/order-errors.js';

export function assertProposalMinimum(
  amount: number,
  minimum: number | null,
): void {
  if (minimum !== null && amount < minimum) {
    throw new AppException(
      HttpStatus.BAD_REQUEST,
      ORDER_ERROR_CODES.PROPOSAL_PRICE_BELOW_MINIMUM,
      ORDER_ERROR_MESSAGES.PROPOSAL_PRICE_BELOW_MINIMUM,
      { data: { minimumAllowedPrice: minimum } },
    );
  }
  if (minimum !== null && !isWholeVndAmount(amount)) {
    throw new AppException(
      HttpStatus.BAD_REQUEST,
      ORDER_ERROR_CODES.INVALID_STATE_TRANSITION,
      'The agreed price must be a positive whole VND amount.',
    );
  }
}
