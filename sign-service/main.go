// Minimal signature service: presigned URL + app list. Ensures bucket "apps" exists on startup.
package main

import (
	"context"
	"encoding/json"
	"log"
	"net/http"
	"net/url"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/minio/minio-go/v7"
	"github.com/minio/minio-go/v7/pkg/credentials"
)

var (
	minioClient   *minio.Client   // 内网：BucketExists, MakeBucket, ListObjects
	presignClient *minio.Client   // MINIO_PUBLIC_URL：仅用于生成预签名，签名与浏览器请求 Host 一致
	bucket        string
	presignExpiry time.Duration
	useSSL        bool
	endPoint      string
	portStr       string
)

func env(key, def string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return def
}

func mustEnv(key string) string {
	v := os.Getenv(key)
	if v == "" {
		log.Fatalf("Missing env %s", key)
	}
	return v
}

func main() {
	accessKey := env("MINIO_ACCESS_KEY", os.Getenv("MINIO_ROOT_USER"))
	secretKey := env("MINIO_SECRET_KEY", os.Getenv("MINIO_ROOT_PASSWORD"))
	if accessKey == "" || secretKey == "" {
		log.Fatal("Missing MINIO_ACCESS_KEY/MINIO_SECRET_KEY or MINIO_ROOT_USER/MINIO_ROOT_PASSWORD")
	}

	endPoint = env("MINIO_ENDPOINT", "minio")
	portStr = env("MINIO_PORT", "9000")
	useSSL = env("MINIO_USE_SSL", "false") == "true"
	bucket = env("MINIO_APPS_BUCKET", "apps")
	presignSec, _ := strconv.Atoi(env("PRESIGN_EXPIRY_SECONDS", "300"))
	presignExpiry = time.Duration(presignSec) * time.Second
	publicURL := strings.TrimSuffix(env("MINIO_PUBLIC_URL", "http://localhost:9000"), "/")

	// 内网客户端：建桶、列对象
	endpoint := endPoint + ":" + portStr
	var err error
	minioClient, err = minio.New(endpoint, &minio.Options{
		Creds:  credentials.NewStaticV4(accessKey, secretKey, ""),
		Secure: useSSL,
	})
	if err != nil {
		log.Fatalf("MinIO client: %v", err)
	}

	// 预签名专用客户端：使用 MINIO_PUBLIC_URL 作为 endpoint，生成的签名与浏览器请求的 Host 一致
	publicEndpoint, publicSecure, err := parsePublicURL(publicURL)
	if err != nil {
		log.Fatalf("MINIO_PUBLIC_URL: %v", err)
	}
	// Region 显式指定，避免预签名时请求 GET bucket?location= 到 MINIO_PUBLIC_URL（容器内连 localhost 会失败）
	presignClient, err = minio.New(publicEndpoint, &minio.Options{
		Creds:   credentials.NewStaticV4(accessKey, secretKey, ""),
		Secure:  publicSecure,
		Region:  "us-east-1",
	})
	if err != nil {
		log.Fatalf("MinIO presign client: %v", err)
	}

	time.Sleep(3 * time.Second)
	if err := ensureBucket(); err != nil {
		log.Fatalf("Bucket: %v", err)
	}

	http.HandleFunc("/sign", handleSign)
	http.HandleFunc("/api/apps", handleListApps)

	listenPort := env("PORT", "3000")
	log.Printf("Sign service listening on %s, apps bucket=%s", listenPort, bucket)
	if err := http.ListenAndServe(":"+listenPort, nil); err != nil {
		log.Fatal(err)
	}
}

func ensureBucket() error {
	ctx := context.Background()
	for attempt := 1; attempt <= 15; attempt++ {
		ok, err := minioClient.BucketExists(ctx, bucket)
		if err != nil {
			log.Printf("Bucket check/create attempt %d/15: %v", attempt, err)
			if attempt == 15 {
				return err
			}
			time.Sleep(2 * time.Second)
			continue
		}
		if !ok {
			if err := minioClient.MakeBucket(ctx, bucket, minio.MakeBucketOptions{Region: "us-east-1"}); err != nil {
				log.Printf("Bucket check/create attempt %d/15: %v", attempt, err)
				if attempt == 15 {
					return err
				}
				time.Sleep(2 * time.Second)
				continue
			}
			log.Printf("Created bucket: %s", bucket)
		}
		// 允许匿名 GetObject，使 nginx /files/ 代理（无认证）可访问
		if err := setBucketPublicRead(ctx); err != nil {
			log.Printf("SetBucketPolicy (public read): %v", err)
		}
		return nil
	}
	return nil
}

// setBucketPublicRead 设置桶策略：允许匿名 GetObject，便于 nginx /files/ 代理访问
func setBucketPublicRead(ctx context.Context) error {
	policy := `{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"AWS":["*"]},"Action":["s3:GetObject"],"Resource":["arn:aws:s3:::` + bucket + `/*"]}]}`
	return minioClient.SetBucketPolicy(ctx, bucket, policy)
}

// parsePublicURL 从 MINIO_PUBLIC_URL 解析 endpoint 与是否 HTTPS，供预签名客户端使用
func parsePublicURL(publicURL string) (endpoint string, secure bool, err error) {
	u, err := url.Parse(publicURL)
	if err != nil {
		return "", false, err
	}
	secure = u.Scheme == "https"
	if u.Port() != "" {
		endpoint = u.Hostname() + ":" + u.Port()
	} else {
		if secure {
			endpoint = u.Hostname() + ":443"
		} else {
			endpoint = u.Hostname() + ":80"
		}
	}
	return endpoint, secure, nil
}

func handleSign(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	method := r.URL.Query().Get("method")
	objectName := r.URL.Query().Get("objectName")
	if method == "" || objectName == "" {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusBadRequest)
		json.NewEncoder(w).Encode(map[string]string{"error": "Missing method or objectName"})
		return
	}
	ctx := context.Background()
	var presignedURL string
	switch method {
	case "put":
		u, err := presignClient.PresignedPutObject(ctx, bucket, objectName, presignExpiry)
		if err != nil {
			log.Printf("Presign error: %v", err)
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusInternalServerError)
			json.NewEncoder(w).Encode(map[string]string{"error": err.Error()})
			return
		}
		presignedURL = u.String()
	case "get":
		u, err := presignClient.PresignedGetObject(ctx, bucket, objectName, presignExpiry, nil)
		if err != nil {
			log.Printf("Presign error: %v", err)
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusInternalServerError)
			json.NewEncoder(w).Encode(map[string]string{"error": err.Error()})
			return
		}
		presignedURL = u.String()
	default:
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusBadRequest)
		json.NewEncoder(w).Encode(map[string]string{"error": "Invalid method"})
		return
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]string{"url": presignedURL})
}

func handleListApps(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	ctx := context.Background()
	ch := minioClient.ListObjects(ctx, bucket, minio.ListObjectsOptions{Recursive: true})
	appSet := make(map[string]struct{})
	for obj := range ch {
		if obj.Err != nil {
			log.Printf("List apps error: %v", obj.Err)
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusInternalServerError)
			json.NewEncoder(w).Encode(map[string]string{"error": obj.Err.Error()})
			return
		}
		parts := strings.SplitN(obj.Key, "/", 2)
		if len(parts) > 1 {
			appSet[parts[0]] = struct{}{}
		}
	}
	apps := make([]string, 0, len(appSet))
	for name := range appSet {
		apps = append(apps, name)
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]interface{}{"apps": apps})
}
