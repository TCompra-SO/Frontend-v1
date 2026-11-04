import { useTranslation } from "react-i18next";
import useShowNotification, { useShowLoadingMessage } from "./utilHooks";
import { LoadingDataContext } from "../contexts/LoadingDataContext";
import { useContext, useEffect, useRef, useState } from "react";
import { useApiParams } from "../models/Interfaces";
import { ValidateSaleRequest } from "../models/Requests";
import useApi from "./useApi";
import { defaultErrorMsg } from "../utilities/globals";
import {
  Action,
  RequirementType,
  SystemNotificationType,
} from "../utilities/types";
import { getValidateRecordService } from "../utilities/globalFunctions";
import { MainSocketsContext } from "../contexts/MainSocketsContext";
import useSystemNotification from "./useSystemNotification";
import { Requirement } from "../models/MainInterfaces";
import dayjs from "dayjs";
import makeRequest from "../utilities/globalFunctions";
import { sendNotificationService } from "../services/requests/notificationService";

export function useValidateSale() {
  const { t } = useTranslation();
  const { showNotification } = useShowNotification();
  const { showLoadingMessage } = useShowLoadingMessage();
  const { getNotification } = useContext(MainSocketsContext);
  const { getSystemNotification } = useSystemNotification();
  const { updateIdAndActionAdminQueue, deleteFromIdAndActionAdminQueue } =
    useContext(LoadingDataContext);

  const [apiParams, setApiParams] = useState<useApiParams<ValidateSaleRequest>>(
    { service: null, method: "get" },
  );
  const { responseData, error, errorMsg, fetchData } =
    useApi<ValidateSaleRequest>(apiParams);

  // Refs para tener disponible el requirement y el value al responder
  const pendingRequirement = useRef<Requirement | null>(null);
  const pendingValue = useRef<boolean | null>(null);

  /** Cleanup */
  useEffect(() => {
    return () => {
      if (apiParams.dataToSend?.requirementId)
        deleteFromIdAndActionAdminQueue(apiParams.dataToSend.requirementId);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Ejecutar request */
  useEffect(() => {
    if (apiParams.service) fetchData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiParams]);

  /** Manejar respuesta: toast + notificación al creador */
  useEffect(() => {
    async function handleResponse() {
      try {
        if (responseData) {
          showNotification(
            "success",
            t(
              responseData.value
                ? "saleValidatedSuccessfully"
                : "saleInvalidatedSuccessfully",
            ),
          );

          // 🔥 Enviar notificación al backend de Users
          await notifyCreator();
        } else if (error) {
          showNotification("error", errorMsg);
        }
      } catch (e) {
        console.log(e);
        showNotification("error", t(defaultErrorMsg));
      } finally {
        if (apiParams.dataToSend?.requirementId)
          deleteFromIdAndActionAdminQueue(apiParams.dataToSend.requirementId);
        showLoadingMessage(false);
      }
    }
    handleResponse();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [responseData, error]);

  /** Crea y envía la notificación al creador de la liquidación */
  async function notifyCreator() {
    const requirement = pendingRequirement.current;
    const value = pendingValue.current;
    if (!requirement || value === null) return;

    // El creador puede ser un subusuario o el dueño de la empresa
    const receiverId = requirement.subUser?.uid ?? requirement.user.uid;
    if (!receiverId) return;

    const notificationFn = getSystemNotification(
      value
        ? SystemNotificationType.VALIDATE_SALE
        : SystemNotificationType.INVALIDATE_SALE,
    );
    const basicNotification = notificationFn(requirement.title);

    // getNotification añade senderId, senderName, senderImage y type: DIRECT
    const notification = getNotification({
      ...basicNotification,
      receiverId,
      targetId: requirement.key,
      targetType: RequirementType.SALE,
      timestamp: dayjs().toISOString(),
    });

    await makeRequest({
      service: sendNotificationService(),
      method: "post",
      dataToSend: { notification },
    });

    // limpiar refs
    pendingRequirement.current = null;
    pendingValue.current = null;
  }

  /** Nueva firma: recibe el Requirement completo */
  async function validateSale(requirement: Requirement, value: boolean) {
    showLoadingMessage(true);

    console.log("🔍 typeof requirement:", typeof requirement);
    console.log("🔍 requirement.key:", requirement.key);
    console.log("🔍 typeof requirement.key:", typeof requirement.key);
    console.log("🔍 payload a enviar:", {
      requirementId: requirement.key,
      value,
    });

    pendingRequirement.current = requirement;
    pendingValue.current = value;
    updateIdAndActionAdminQueue(
      requirement.key,
      value ? Action.VALIDATE : Action.INVALIDATE,
    );
    setApiParams({
      service: getValidateRecordService(RequirementType.SALE),
      method: "post",
      dataToSend: {
        requirementId: requirement.key,
        value,
      },
    });
  }

  return {
    validateSale,
  };
}
