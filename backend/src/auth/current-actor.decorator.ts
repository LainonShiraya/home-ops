import {
  createParamDecorator,
  ExecutionContext,
  UnauthorizedException,
} from '@nestjs/common';

export const CurrentActor = createParamDecorator(
  (_data: unknown, context: ExecutionContext): string => {
    const request = context.switchToHttp().getRequest<{
      user?: { id?: unknown };
    }>();
    const userId = request.user?.id;
    if (typeof userId !== 'string' || userId.length === 0) {
      throw new UnauthorizedException('An authenticated actor is required.');
    }
    return userId;
  },
);
