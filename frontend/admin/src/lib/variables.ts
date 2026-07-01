import { useQueryClient } from '@tanstack/react-query';
import {
  useCreateVariable as useCreateVariableSdk,
  useDeleteVariable as useDeleteVariableSdk,
  useListVariables,
  useUpdateVariable as useUpdateVariableSdk,
  type VariableListResponse,
  type VariableRequest,
  type VariableResponse,
} from '@/lib/sdk';

export type Variable = VariableResponse;
export type VariableList = VariableListResponse;
export type VariableInput = VariableRequest;

const variableKey = ['/api/variables'];

export function useVariables() {
  return useListVariables({ query: { staleTime: 30_000 } });
}

export function useCreateVariable() {
  const queryClient = useQueryClient();
  return useCreateVariableSdk({
    mutation: {
      onSuccess: () => queryClient.invalidateQueries({ queryKey: variableKey }),
    },
  });
}

export function useUpdateVariable() {
  const queryClient = useQueryClient();
  return useUpdateVariableSdk({
    mutation: {
      onSuccess: () => queryClient.invalidateQueries({ queryKey: variableKey }),
    },
  });
}

export function useDeleteVariable() {
  const queryClient = useQueryClient();
  return useDeleteVariableSdk({
    mutation: {
      onSuccess: () => queryClient.invalidateQueries({ queryKey: variableKey }),
    },
  });
}
