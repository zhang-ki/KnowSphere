# syntax=docker/dockerfile:1
FROM maven:3.9.11-eclipse-temurin-21 AS build
WORKDIR /workspace

COPY pom.xml ./
RUN mvn -B dependency:go-offline

COPY src ./src
RUN mvn -B -DskipTests package

FROM eclipse-temurin:21-jre-alpine AS runtime
WORKDIR /app

RUN addgroup -S knowsphere && adduser -S knowsphere -G knowsphere \
    && mkdir -p /var/lib/knowsphere/storage \
    && chown -R knowsphere:knowsphere /var/lib/knowsphere /app

COPY --from=build /workspace/target/knowsphere-backend-*.jar /app/knowsphere-backend.jar

USER knowsphere
EXPOSE 8080

ENTRYPOINT ["java", "-jar", "/app/knowsphere-backend.jar"]
