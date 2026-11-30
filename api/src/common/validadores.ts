import { registerDecorator, ValidationOptions } from 'class-validator';
import { isYmd } from './date-utils';

/**
 * Data no formato AAAA-MM-DD que realmente existe no calendário.
 * Uma expressão regular sozinha aceitaria 2026-13-45; esta não.
 */
export function EhData(opcoes?: ValidationOptions) {
  return function (alvo: object, propriedade: string) {
    registerDecorator({
      name: 'ehData',
      target: alvo.constructor,
      propertyName: propriedade,
      options: { message: `${propriedade} deve ser uma data válida no formato AAAA-MM-DD`, ...opcoes },
      validator: { validate: (valor: unknown) => isYmd(valor) },
    });
  };
}
