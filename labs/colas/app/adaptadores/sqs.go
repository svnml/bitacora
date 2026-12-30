// Package adaptadores conecta los puertos con tecnologías concretas.
package adaptadores

import (
	"context"
	"net"
	"strconv"
	"time"

	"github.com/aws/aws-sdk-go-v2/aws"
	awshttp "github.com/aws/aws-sdk-go-v2/aws/transport/http"
	"github.com/aws/aws-sdk-go-v2/config"
	"github.com/aws/aws-sdk-go-v2/service/sqs"
	"github.com/aws/aws-sdk-go-v2/service/sqs/types"

	"bitacora/colas/aplicacion"
)

// SQS implementa aplicacion.Cola. Habla con AWS o con un emulador según AWS_ENDPOINT_URL_SQS.
type SQS struct {
	cliente *sqs.Client
	url     string
}

func NuevaSQS(ctx context.Context, url string) (*SQS, error) {
	// Sin estos límites, una conexión que nadie contesta deja al consumidor detenido medio minuto.
	http := awshttp.NewBuildableClient().
		WithDialerOptions(func(d *net.Dialer) { d.Timeout = 2 * time.Second }).
		WithTimeout(15 * time.Second) // Más que los 10 segundos que espera Recibir.
	cfg, err := config.LoadDefaultConfig(ctx, config.WithHTTPClient(http))
	if err != nil {
		return nil, err
	}
	return &SQS{cliente: sqs.NewFromConfig(cfg), url: url}, nil
}

// Recibir espera hasta 10 segundos por un mensaje, en vez de preguntar sin parar.
func (s *SQS) Recibir(ctx context.Context) ([]aplicacion.Mensaje, error) {
	r, err := s.cliente.ReceiveMessage(ctx, &sqs.ReceiveMessageInput{
		QueueUrl:                    &s.url,
		MaxNumberOfMessages:         1,
		WaitTimeSeconds:             10,
		MessageSystemAttributeNames: []types.MessageSystemAttributeName{types.MessageSystemAttributeNameApproximateReceiveCount},
	})
	if err != nil {
		return nil, err
	}
	var mensajes []aplicacion.Mensaje
	for _, m := range r.Messages {
		intentos, _ := strconv.Atoi(m.Attributes[string(types.MessageSystemAttributeNameApproximateReceiveCount)])
		mensajes = append(mensajes, aplicacion.Mensaje{
			Recibo: aws.ToString(m.ReceiptHandle), Cuerpo: aws.ToString(m.Body), Intentos: intentos,
		})
	}
	return mensajes, nil
}

func (s *SQS) Borrar(ctx context.Context, m aplicacion.Mensaje) error {
	_, err := s.cliente.DeleteMessage(ctx, &sqs.DeleteMessageInput{QueueUrl: &s.url, ReceiptHandle: &m.Recibo})
	return err
}

// Posponer cambia cuándo vuelve a ser visible el mensaje.
func (s *SQS) Posponer(ctx context.Context, m aplicacion.Mensaje, espera time.Duration) error {
	_, err := s.cliente.ChangeMessageVisibility(ctx, &sqs.ChangeMessageVisibilityInput{
		QueueUrl: &s.url, ReceiptHandle: &m.Recibo, VisibilityTimeout: int32(espera.Seconds()),
	})
	return err
}

func (s *SQS) Enviar(ctx context.Context, cuerpo string) error {
	_, err := s.cliente.SendMessage(ctx, &sqs.SendMessageInput{QueueUrl: &s.url, MessageBody: &cuerpo})
	return err
}

// Estado cuenta los mensajes que esperan y los que alguien está procesando.
func (s *SQS) Estado(ctx context.Context) (esperando, enProceso int, err error) {
	r, err := s.cliente.GetQueueAttributes(ctx, &sqs.GetQueueAttributesInput{
		QueueUrl: &s.url, AttributeNames: []types.QueueAttributeName{types.QueueAttributeNameAll},
	})
	if err != nil {
		return 0, 0, err
	}
	esperando, _ = strconv.Atoi(r.Attributes["ApproximateNumberOfMessages"])
	enProceso, _ = strconv.Atoi(r.Attributes["ApproximateNumberOfMessagesNotVisible"])
	return esperando, enProceso, nil
}

// Devolver manda los mensajes de esta cola, que es una DLQ, de vuelta a la original.
func (s *SQS) Devolver(ctx context.Context) error {
	r, err := s.cliente.GetQueueAttributes(ctx, &sqs.GetQueueAttributesInput{
		QueueUrl: &s.url, AttributeNames: []types.QueueAttributeName{types.QueueAttributeNameQueueArn},
	})
	if err != nil {
		return err
	}
	_, err = s.cliente.StartMessageMoveTask(ctx, &sqs.StartMessageMoveTaskInput{SourceArn: aws.String(r.Attributes["QueueArn"])})
	return err
}
